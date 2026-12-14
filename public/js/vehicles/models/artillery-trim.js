// Close-up mechanical and armor trim for the rocket artillery truck (`artillery`).
// Every detail is authored into an existing part's `rounds` set (zero extra draw
// calls) and carries its parent assembly's fragment `tag` so wrecks and fragments
// decompose cleanly. Mirrors `tank-trim.js` (bevel: 0 on crisp flat plates) and
// matches the vehicle's team woodland/desert livery across mudguards, lockers,
// bumper cheeks and outrigger housings for crisp 150 m readability.
import { barrel, lamp, whip } from './round-parts.js';

function box(set, min, max, material, tag = null) {
  set.box({ min, max, material, bevel: 0, tag });
}

function panel(set, axis, polygon, range, material, tag = null, bevel = 0) {
  set.prism({ axis, polygon, range, material, tag, bevel });
}

function pair(side, lo, hi) {
  return side < 0 ? [-hi, -lo] : [lo, hi];
}

/**
 * Heavy 6x6 chassis, axles, differentials, leaf springs, mid-frame equipment
 * (left spare tire + armored tool locker, right armored diesel fuel tank + air
 * brake tanks), hydraulic stabilizer outriggers/jacks, rear bumper + lights, and
 * vertical exhaust stack with perforated heat shield.
 */
export function dressArtilleryChassis(hull, detailed) {
  const set = hull.rounds;

  // Heavy C-channel frame rail flange, longitudinal driveshaft and wheel-well shadow shields (no daylight leaks).
  set.tube({ points: [[0, 0.60, -2.65], [0, 0.60, 2.50]], r: 0.052, seg: 5, caps: false, material: 'gunmetal' });
  box(set, [-0.66, 0.94, -3.38], [0.66, 1.03, 3.38], 'gunmetal');
  box(set, [-0.84, 0.60, -3.28], [0.84, 1.12, -2.06], 'dark');
  box(set, [-0.84, 0.60, 0.70], [0.84, 1.16, 3.12], 'dark');

  // Three heavy tubular axles, cast differential housings, leaf-spring packs and shocks.
  for (const [z, diffX] of [[-2.7, -0.14], [1.3, 0.12], [2.5, -0.10]]) {
    set.tube({ points: [[-0.86, 0.57, z], [0.86, 0.57, z]], r: 0.082, seg: 5, caps: false, material: 'gunmetal' });
    box(set, [diffX - 0.16, 0.42, z - 0.16], [diffX + 0.16, 0.72, z + 0.16], 'dark');
  }
  for (const side of [-1, 1]) {
    const [sx0, sx1] = pair(side, 0.64, 0.76);
    // Front leaf spring pack + shock absorber.
    box(set, [sx0, 0.58, -3.20], [sx1, 0.68, -2.20], 'dark');
    set.tube({ points: [[side * 0.72, 0.60, -2.56], [side * 0.66, 1.02, -2.42]], r: 0.032, seg: 4, caps: false, material: 'steel' });
    // Rear tandem walking-beam bogie springs + shocks.
    box(set, [sx0, 0.62, 0.84], [sx1, 0.74, 2.96], 'dark');
    for (const z of [1.46, 2.34]) {
      set.tube({ points: [[side * 0.72, 0.62, z], [side * 0.64, 1.04, z + (z < 1.9 ? 0.14 : -0.14)]], r: 0.032, seg: 4, caps: false, material: 'steel' });
    }
    // Team-painted armored mudguard decks over the rear tandem bogie (matches Tank/reference camo).
    const [m0, m1] = pair(side, 0.80, 1.36);
    box(set, [m0, 1.15, 0.68], [m1, 1.26, 3.16], 'paint');
    panel(set, 'x', [[1.15, 0.68], [1.26, 0.68], [1.02, 0.56], [0.95, 0.61]], [m0, m1], 'panel');
    // Subtle Panzer-style diagonal double tactical ticks on rear fender edge.
    const [st0, st1] = pair(side, 1.355, 1.372);
    for (const z of [1.74, 1.92]) {
      panel(set, 'x', [[1.16, z], [1.16, z + 0.075], [1.25, z - 0.04], [1.25, z - 0.115]], [st0, st1], 'stripe');
    }
    // Ribbed rear rubber mudflap (breaks away with flap tag).
    const flapTag = side < 0 ? 'flap-left' : 'flap-right';
    box(set, [m0, 0.44, 3.24], [m1, 1.12, 3.31], 'rubber', flapTag);
    box(set, [m0, 1.04, 3.22], [m1, 1.14, 3.34], 'drab', flapTag);
  }

  // Mid-frame tactical equipment (between cab rear -1.4 and rear bogie 0.68):
  // Left side: armored spare tire rack + camouflaged tool locker with latches (tag: locker-left).
  {
    const tag = 'locker-left';
    set.lathe({
      at: [-1.18, 0.97, -0.82], axis: 'x', seg: 10, tag, material: 'rubber',
      profile: [
        [-0.12, 0, 0.8, 'dark'], [-0.11, 0.27, 0.9, 'drab'],
        [-0.11, 0.39, 1, 'rubber'], [0.11, 0.39, 1, 'rubber'],
        [0.12, 0.27, 0.9, 'drab'], [0.09, 0.12, 0.8, 'dark'], [0.12, 0, 0.8, 'dark'],
      ],
    });
    set.tube({ points: [[-0.82, 0.97, -0.82], [-1.31, 0.97, -0.82]], r: 0.045, seg: 5, material: 'gunmetal', tag });
    // Camouflaged armored battery/tool locker aft of spare tire with flush drab door & steel latches.
    box(set, [-1.34, 0.62, -0.34], [-0.80, 1.20, 0.42], 'paint', tag);
    box(set, [-1.355, 0.68, -0.26], [-1.32, 1.14, 0.34], 'panel', tag);
    for (const z of [-0.12, 0.20]) box(set, [-1.368, 0.88, z - 0.04], [-1.33, 0.96, z + 0.04], 'steel', tag);
    box(set, [-1.38, 0.58, -0.30], [-1.22, 0.64, 0.38], 'drab', tag);
  }
  // Right side: armored diesel fuel tank (team drab with dark straps & upper armor shroud) + air tanks (tag: locker-right).
  {
    const tag = 'locker-right';
    set.lathe({
      at: [1.10, 0.90, -1.18], axis: 'z', seg: 8, tag, material: 'drab',
      profile: [
        [0.00, 0, 0.8, 'panel'], [0.03, 0.27, 1, 'drab'],
        [0.18, 0.27, 1, 'dark'], [0.26, 0.286, 1, 'dark'], [0.27, 0.27, 1, 'drab'],
        [0.88, 0.27, 1, 'dark'], [0.96, 0.286, 1, 'dark'], [0.97, 0.27, 1, 'drab'],
        [1.14, 0.27, 1, 'drab'], [1.17, 0, 0.8, 'panel'],
      ],
    });
    box(set, [0.80, 1.12, -1.18], [1.34, 1.22, 0.40], 'paint', tag);
    set.lathe({ at: [1.16, 1.22, -0.60], axis: 'y', seg: 6, tag, material: 'steel', profile: [[0, 0], [0, 0.055], [0.05, 0.065, 1, 'brass'], [0.08, 0, 1, 'brass']] });
    box(set, [1.22, 0.58, -1.14], [1.38, 0.64, -0.02], 'drab', tag);
    for (const y of [0.74, 0.98]) {
      set.lathe({
        at: [1.14, y, 0.04], axis: 'z', seg: 6, tag, material: 'drab',
        profile: [[0, 0], [0.03, 0.11], [0.35, 0.11], [0.38, 0]],
      });
    }
  }

  // Hydraulic stabilizer outriggers / jacks: mid-chassis pair (ahead of rear bogie) + rear pair!
  // Painted housings in team `panel`/`drab` (matching reference) with `hazard` bands & steel pistons.
  for (const side of [-1, 1]) {
    for (const [z, yPad, yTop] of [[0.54, 0.34, 1.16], [3.26, 0.30, 1.24]]) {
      const x = side * 1.22;
      const [h0, h1] = pair(side, 1.08, 1.35);
      box(set, [h0, 0.64, z - 0.13], [h1, yTop, z + 0.13], 'panel');
      box(set, [pair(side, 1.33, 1.37)[0], 0.72, z - 0.10], [pair(side, 1.33, 1.37)[1], 0.88, z + 0.10], 'hazard');
      set.tube({ points: [[side * 0.66, 0.96, z], [side * 1.14, 1.04, z]], r: 0.042, seg: 4, caps: false, material: 'dark' });
      // Polished steel hydraulic jack piston + heavy hexagonal ground footplate.
      set.lathe({
        at: [x, yPad, z], axis: 'y', seg: 6, material: 'steel',
        profile: [
          [0.00, 0, 0.7, 'dark'], [0.00, 0.165, 0.9, 'dark'],
          [0.05, 0.165, 1, 'gunmetal'], [0.08, 0.068, 1, 'steel'], [0.66 - yPad, 0.068, 1, 'steel'],
        ],
      });
    }
  }

  // Heavy rear underride bumper, tow pintle, hazard shackles & crisp tail-lamp clusters (exact base lamp footprint for EAST readability!).
  box(set, [-1.20, 0.62, 3.40], [1.20, 1.00, 3.58], 'dark');
  box(set, [-0.16, 0.74, 3.55], [0.16, 0.90, 3.61], 'gunmetal');
  for (const side of [-1, 1]) {
    const x = side * 0.62;
    box(set, [x - 0.08, 0.70, 3.52], [x + 0.08, 0.94, 3.59], 'gunmetal');
    set.tube({
      points: [[x - 0.055, 0.80, 3.55], [x - 0.055, 0.72, 3.61], [x + 0.055, 0.72, 3.61], [x + 0.055, 0.80, 3.55]],
      r: 0.022, seg: 4, material: 'hazard', caps: false,
    });
    // Military rectangular tail-lamp cluster at exact [±1.0..±1.2, 0.80..1.00, 3.40..3.60] + under-bar guard & inboard amber turn lamp.
    const [t0, t1] = pair(side, 1.00, 1.20);
    box(set, [t0, 0.80, 3.40], [t1, 1.00, 3.60], 'tail');
    box(set, [t0 - 0.01, 0.76, 3.57], [t1 + 0.01, 0.80, 3.62], 'dark');
    box(set, [pair(side, 0.84, 0.97)[0], 0.84, 3.55], [pair(side, 0.84, 0.97)[1], 0.94, 3.61], 'hazard');
  }

  // Vertical exhaust stack with muffler box & perforated heat shield (ends at emitter [1.1, 3.05, -1.3]).
  {
    const tag = 'stack';
    box(set, [0.64, 0.94, -1.42], [1.08, 1.18, -1.18], 'gunmetal', tag);
    set.tube({ points: [[1.10, 1.06, -1.30], [1.10, 2.95, -1.30], [1.10, 3.07, -1.21]], r: 0.062, seg: 6, caps: false, material: 'gunmetal', tag });
    set.disc({ at: [1.10, 3.075, -1.205], normal: [0, 0.65, 0.76], r: 0.048, seg: 6, material: 'exhaust', tag });
    set.lathe({
      at: [1.10, 1.48, -1.30], axis: 'y', seg: 6, tag, material: 'steel',
      profile: [
        [0.00, 0.065, 0.8, 'dark'], [0.02, 0.098, 1, 'steel'],
        [0.32, 0.098, 1, 'dark'], [0.40, 0.096, 0.8, 'steel'],
        [0.72, 0.098, 1, 'dark'], [0.80, 0.096, 0.8, 'steel'],
        [1.14, 0.098, 1, 'steel'], [1.16, 0.065, 0.8, 'dark'],
      ],
    });
    for (const y of [1.60, 2.46]) box(set, [1.06, y - 0.03, -1.42], [1.14, y + 0.03, -1.28], 'dark', tag);
  }
}

/**
 * Heavy armored forward cab: livery-matched bumper with bullbar, winch fairlead,
 * skid plate, tow shackles, slatted radiator grille, recessed round headlamps +
 * blackout lamps, full-height sculpted fenders (preserving door recog IoU!),
 * crew steps & grab handles, West-Coast mirrors, cab rear blast shield, antennas +
 * GPS mast, split framed windscreen with wipers & blast louvers, and exterior-visible
 * 3D cab interior (steering wheel + glowing fire-control console inside `windscreen`
 * so they hide cleanly in 1P when `artillery-cockpit.js` takes over).
 */
export function dressArtilleryCab(hull, windscreen, seats, detailed) {
  const set = hull.rounds;

  // Heavy front bumper beam (painted drab like reference + dark winch bay), skid plate, bullbar & tow shackles (tag: bumper).
  {
    const tag = 'bumper';
    box(set, [-1.24, 0.64, -3.65], [1.24, 1.18, -3.40], 'drab', tag);
    box(set, [-0.56, 0.72, -3.71], [0.56, 1.08, -3.63], 'dark', tag);
    box(set, [-0.26, 0.82, -3.74], [0.26, 0.96, -3.68], 'gunmetal', tag);
    set.tube({ points: [[-0.22, 0.89, -3.74], [0.22, 0.89, -3.74]], r: 0.025, seg: 4, caps: false, material: 'steel', tag });
    // Angled armored front belly skid plate under bumper.
    panel(set, 'x', [[0.64, -3.56], [0.64, -3.40], [0.48, -2.92], [0.43, -2.96]], [-0.66, 0.66], 'gunmetal', tag);
    // Heavy tubular steel bullbar / brush guard wrapping across grille and headlight bays (<= -3.81).
    set.tube({
      points: [[-1.16, 1.06, -3.54], [-1.16, 1.06, -3.75], [-1.16, 1.54, -3.75], [1.16, 1.54, -3.75], [1.16, 1.06, -3.75], [1.16, 1.06, -3.54]],
      r: 0.032, seg: 5, caps: false, material: 'gunmetal', tag,
    });
    set.tube({ points: [[-1.15, 1.20, -3.75], [1.15, 1.20, -3.75]], r: 0.026, seg: 5, caps: false, material: 'gunmetal', tag });
    for (const side of [-1, 1]) {
      const x = side * 0.56;
      set.tube({ points: [[x, 0.96, -3.74], [x, 1.60, -3.74], [x, 1.60, -3.44]], r: 0.032, seg: 5, caps: false, material: 'gunmetal', tag });
      // U-shaped hazard recovery tow shackle in reinforced clevis block (within minZ >= -3.82).
      const tx = side * 0.48;
      box(set, [tx - 0.09, 0.66, -3.71], [tx + 0.09, 0.90, -3.58], 'gunmetal', tag);
      set.tube({
        points: [[tx - 0.06, 0.80, -3.69], [tx - 0.06, 0.69, -3.81], [tx + 0.06, 0.69, -3.81], [tx + 0.06, 0.80, -3.69]],
        r: 0.028, seg: 4, material: 'hazard', caps: false, tag,
      });
    }
  }

  // Recessed armored radiator grille with horizontal louvers, recessed round headlights + blackout lamps.
  box(set, [-0.56, 1.20, -3.44], [0.56, 1.62, -3.36], 'exhaust');
  for (const y of [1.26, 1.38, 1.50]) {
    box(set, [-0.54, y, -3.465], [0.54, y + 0.042, -3.41], 'gunmetal');
  }
  for (const side of [-1, 1]) {
    const [b0, b1] = pair(side, 0.72, 1.14);
    box(set, [b0, 1.18, -3.45], [b1, 1.44, -3.36], 'dark');
    lamp(set, [side * 0.90, 1.31, -3.41], { axis: 'z', dir: -1, r: 0.105, lens: 'head', bezel: 'steel', seg: 8 });
    const [m0, m1] = pair(side, 1.04, 1.16);
    box(set, [m0, 1.26, -3.46], [m1, 1.36, -3.40], 'hazard');
    const [bo0, bo1] = pair(side, 0.66, 0.82);
    box(set, [bo0, 1.48, -3.50], [bo1, 1.57, -3.38], 'dark');
    box(set, [bo0 + 0.03, 1.495, -3.51], [bo1 - 0.03, 1.525, -3.49], 'head');
  }

  // Cab flanks: full-brow armored wheel-arch flares (matching base y=1.40 so door recog IoU stays >96%!),
  // crew steps, grab handles, door seams, and West-Coast mirrors.
  for (const side of [-1, 1]) {
    const fTag = side < 0 ? 'fender-front-left' : 'fender-front-right';
    const [f0, f1] = pair(side, 1.18, 1.40);
    // Chunky flared military front fender matching original y=1.20..1.40 brow + sloped drop cheeks fore/aft.
    panel(set, 'x', [
      [1.20, -3.40], [1.40, -3.40], [1.40, -2.00], [1.00, -2.00], [1.22, -2.24], [1.22, -3.22],
    ], [f0, f1], 'paint', fTag);
    box(set, [pair(side, 1.34, 1.41)[0], 1.24, -3.34], [pair(side, 1.34, 1.41)[1], 1.34, -3.20], 'hazard', fTag);
    // Heavy crew entry stirrup step below the cab door.
    const [st0, st1] = pair(side, 1.18, 1.37);
    box(set, [st0, 0.62, -1.96], [st1, 0.68, -1.62], 'gunmetal');
    for (const z of [-1.94, -1.64]) {
      set.tube({ points: [[side * 1.24, 0.62, z], [side * 1.24, 1.00, z]], r: 0.018, seg: 4, caps: false, material: 'dark' });
    }
    // Tubular entry grab handle behind the door & flush door handle (avoiding the door recog plate at z = -3.0..-2.2).
    set.tube({
      points: [[side * 1.19, 1.34, -1.52], [side * 1.26, 1.34, -1.52], [side * 1.26, 1.92, -1.52], [side * 1.19, 1.92, -1.52]],
      r: 0.018, seg: 4, material: 'dark', caps: false,
    });
    box(set, [pair(side, 1.19, 1.235)[0], 1.56, -2.14], [pair(side, 1.19, 1.235)[1], 1.62, -2.00], 'steel');
    if (detailed) {
      for (const z of [-3.22, -2.42, -1.58]) {
        set.disc({ at: [side * 1.206, 2.54, z], normal: [side, 0, 0], r: 0.024, seg: 5, material: 'steel' });
      }
      box(set, [pair(side, 1.18, 1.24)[0], 2.42, -3.14], [pair(side, 1.18, 1.24)[1], 2.47, -2.10], 'dark');
    }
    // West-Coast side mirrors on tubular brackets (tag: mirror-left/right; maxX <= 1.43).
    const mTag = side < 0 ? 'mirror-left' : 'mirror-right';
    const mx = side * 1.37;
    for (const y of [2.00, 2.40]) {
      set.tube({ points: [[side * 1.19, y, -3.26], [mx, y, -3.32]], r: 0.015, seg: 4, caps: false, material: 'dark', tag: mTag });
    }
    const [mh0, mh1] = pair(side, 1.33, 1.42);
    box(set, [mh0, 2.02, -3.36], [mh1, 2.38, -3.29], 'dark', mTag);
    box(set, [mh0 + 0.015, 2.05, -3.295], [mh1 - 0.015, 2.35, -3.28], 'steel', mTag);
  }

  // Cab rear blast shield stiffening ribs & angled upper blast-deflector lip (clears stowed pod at -1.15).
  for (const x of [-0.62, 0, 0.62]) box(set, [x - 0.05, 1.32, -1.40], [x + 0.05, 2.66, -1.32], 'dark');
  panel(set, 'x', [[2.68, -1.44], [2.78, -1.44], [2.85, -1.31], [2.75, -1.30]], [-1.16, 1.16], 'panel');

  // Whip antenna + modern GPS/SATCOM mast on cab rear left (tag: antenna; thin whips don't grow maxY).
  whip(set, [-1.06, 2.80, -1.50], 1.65, { tag: 'antenna', lean: [-0.04, 0.14], r: [0.028, 0.012] });
  set.lathe({
    at: [-0.80, 2.80, -1.52], axis: 'y', seg: 6, tag: 'antenna', material: 'gunmetal',
    profile: [[0, 0], [0, 0.055], [0.06, 0.024], [0.46, 0.024], [0.48, 0.095, 1, 'radome'], [0.55, 0.095, 1, 'radome'], [0.57, 0, 1, 'radome']],
  });

  // Sculpted cab interior inside `hull`: lower dash (<= y=1.78, z <= -3.00 for @cockpits!), seats, shifter.
  box(set, [-1.00, 1.20, -3.22], [1.00, 1.76, -3.02], 'dark');
  box(set, [-0.14, 1.20, -3.02], [0.14, 1.56, -2.30], 'dark');
  set.tube({ points: [[-0.04, 1.54, -2.66], [-0.08, 1.84, -2.74]], r: 0.018, seg: 4, caps: false, material: 'steel' });
  for (const id of ['driver', 'launcher']) {
    const [sx, sy, sz] = seats[id];
    box(set, [sx - 0.28, 1.22, sz - 0.24], [sx + 0.28, sy - 0.16, sz + 0.22], 'seat');
    box(set, [sx - 0.27, sy - 0.16, sz + 0.14], [sx + 0.27, sy + 0.36, sz + 0.32], 'seat');
    box(set, [sx - 0.14, sy + 0.36, sz + 0.18], [sx + 0.14, sy + 0.52, sz + 0.30], 'dark');
  }

  // Windscreen part (folds away in 1P via `firstPersonHidden: [windscreen]`):
  // Split armored windscreen frame, sun visor brow, dual wipers, thin front + side glass,
  // PLUS untagged exterior-view steering wheel & fire-control MFD console (stay in wreck, hide in 1P!).
  const wr = windscreen.rounds;
  {
    const tag = 'windscreen';
    for (const x of [-1.11, 1.11]) box(wr, [x - 0.09, 1.76, -3.41], [x + 0.09, 2.62, -3.21], 'paint', tag);
    box(wr, [-0.075, 1.76, -3.41], [0.075, 2.62, -3.23], 'dark', tag);
    box(wr, [-1.20, 2.52, -3.42], [1.20, 2.66, -3.21], 'paint', tag);
    box(wr, [-1.20, 1.74, -3.42], [1.20, 1.84, -3.21], 'dark', tag);
    panel(wr, 'x', [[2.54, -3.48], [2.62, -3.48], [2.66, -3.38], [2.56, -3.38]], [-1.14, 1.14], 'panel', tag);
    for (const [x0, x1] of [[-1.02, -0.075], [0.075, 1.02]]) {
      box(wr, [x0, 1.84, -3.33], [x1, 2.52, -3.29], 'glass', tag);
      const mid = (x0 + x1) / 2;
      wr.tube({ points: [[mid - 0.30, 1.86, -3.36], [mid + 0.24, 2.06, -3.36]], r: 0.014, seg: 4, caps: false, material: 'dark', tag });
    }
    for (const side of [-1, 1]) {
      const [gx0, gx1] = pair(side, 1.08, 1.13);
      box(wr, [gx0, 1.80, -3.00], [gx1, 2.40, -2.20], 'glass', null);
    }
  }
  {
    const [dx] = seats.driver;
    const [lx] = seats.launcher;
    box(wr, [dx - 0.26, 1.74, -3.20], [dx + 0.26, 1.88, -3.00], 'dark');
    wr.tube({ points: [[dx, 1.62, -3.14], [dx, 1.89, -2.92]], r: 0.032, seg: 4, caps: false, material: 'gunmetal' });
    wr.torus({ at: [dx, 1.90, -2.91], axis: 'z', R: 0.19, r: 0.022, seg: 10, tube: 4, material: 'dark' });
    for (const a of [0.2, 2.94, 4.71]) {
      wr.tube({ points: [[dx, 1.90, -2.91], [dx + Math.cos(a) * 0.18, 1.90 + Math.sin(a) * 0.18, -2.91]], r: 0.014, seg: 4, caps: false, material: 'gunmetal' });
    }
    box(wr, [lx - 0.24, 1.76, -3.18], [lx + 0.24, 2.04, -2.98], 'gunmetal');
    box(wr, [lx - 0.20, 1.80, -2.99], [lx + 0.20, 2.00, -2.965], 'screen');
  }
}

/**
 * Roof hatch ring mount (`swivel`) and hyper-detailed .50 cal HMG (`hmg`):
 * bolted circular turret race, pintle yoke, ribbed barrel with flash hider ending
 * at exact `ring.muzzle` (z = -3.50), faceted 3-piece armored gun shield with real
 * open vision slot, ammo box + brass belt feed, and twin spade grips aligned to
 * the top-gunner's hands.
 */
export function dressArtilleryRing(hull, swivel, hmg, ring, gx, hatch, overHatch, detailed) {
  const [rx, ry, rz] = ring.pivot;
  const sw = swivel.rounds;
  const tag = 'ring';

  if (overHatch) {
    sw.lathe({
      at: [rx, 2.80, rz], axis: 'y', seg: 12, tag, material: 'gunmetal',
      profile: [[0, 0.44], [0, 0.68], [0.06, 0.68], [0.10, 0.64], [0.10, 0.44], [0, 0.44]],
    });
  } else {
    sw.lathe({
      at: [rx, 2.80, rz], axis: 'y', seg: 10, tag, material: 'gunmetal',
      profile: [
        [0.00, 0, 0.8, 'dark'], [0.00, 0.30, 0.9, 'gunmetal'], [0.06, 0.30, 1, 'gunmetal'],
        [0.10, 0.14, 1, 'dark'], [0.14, 0.085, 1, 'steel'],
        [ry - 2.80 - 0.04, 0.085, 1, 'steel'], [ry - 2.80 - 0.04, 0],
      ],
    });
    for (const side of [-1, 1]) {
      box(sw, [rx + side * 0.10 - 0.025, ry - 0.12, rz - 0.06], [rx + side * 0.10 + 0.025, ry + 0.03, rz + 0.06], 'gunmetal', tag);
    }
    const hSet = hull.rounds;
    box(hSet, [gx - 0.42, 2.80, hatch.z1 - 0.02], [gx + 0.42, 2.91, hatch.z1 + 0.24], 'panel', 'hatch');
    box(hSet, [gx - 0.34, 2.90, hatch.z1 + 0.02], [gx + 0.34, 2.93, hatch.z1 + 0.20], 'dark', 'hatch');
  }

  // .50 cal HMG assembly (pitch node, exact muzzle at rz - ring.muzzle).
  const g = hmg.rounds;
  box(g, [rx - 0.085, ry - 0.095, rz - 0.42], [rx + 0.085, ry + 0.10, rz + 0.22], 'dark', tag);
  box(g, [rx - 0.09, ry + 0.10, rz - 0.22], [rx + 0.09, ry + 0.17, rz + 0.20], 'gunmetal', tag);
  g.tube({ points: [[rx + 0.085, ry + 0.02, rz + 0.04], [rx + 0.15, ry + 0.02, rz + 0.04]], r: 0.014, seg: 4, material: 'steel', tag });
  box(g, [rx - 0.025, ry + 0.17, rz + 0.10], [rx + 0.025, ry + 0.24, rz + 0.15], 'dark', tag);
  // Multi-station lathed heavy barrel + perforated cooling jacket + flash hider ending right at rz - ring.muzzle.
  const bLen = ring.muzzle - 0.38;
  barrel(g, [rx, ry, rz - 0.38], [
    [0.00, 0.068, 'dark'],
    [0.24, 0.068, 'dark'],
    [0.26, 0.040, 'gunmetal'],
    [bLen - 0.20, 0.036, 'gunmetal'],
    [bLen - 0.18, 0.052, 'dark'],
    [bLen, 0.056, 'dark'],
  ], { tag, seg: 8, bore: 0.56 });
  // 3-piece armored gun shield with REAL open viewing slot over the barrel (maxY <= 3.68).
  for (const side of [-1, 1]) {
    const [sh0, sh1] = pair(side, 0.12, 0.44);
    box(g, [rx + sh0, ry - 0.10, rz - 0.56], [rx + sh1, ry + 0.46, rz - 0.50], 'paint', tag);
    const [s0, s1] = pair(side, 0.40, 0.46);
    panel(g, 'x', [[ry - 0.10, rz - 0.50], [ry + 0.46, rz - 0.50], [ry + 0.36, rz - 0.26], [ry - 0.10, rz - 0.26]], [s0, s1], 'panel', tag);
  }
  // Upper brow plate spanning above the open viewing slit + lower apron under the barrel.
  box(g, [rx - 0.36, ry + 0.32, rz - 0.56], [rx + 0.36, ry + 0.48, rz - 0.50], 'panel', tag);
  box(g, [rx - 0.12, ry - 0.10, rz - 0.56], [rx + 0.12, ry + 0.10, rz - 0.50], 'gunmetal', tag);
  // Left ammo box + brass belt feed + rear twin spade grips aligned to grips.left/right.
  box(g, [rx - 0.45, ry - 0.26, rz - 0.18], [rx - 0.12, ry + 0.07, rz + 0.16], 'drab', tag);
  box(g, [rx - 0.14, ry - 0.01, rz - 0.10], [rx - 0.07, ry + 0.07, rz + 0.08], 'brass', tag);
  box(g, [rx - 0.16, ry - 0.06, rz + 0.22], [rx + 0.16, ry + 0.03, rz + 0.27], 'dark', tag);
  for (const side of [-1, 1]) {
    g.tube({ points: [[rx + side * 0.14, ry - 0.14, rz + 0.28], [rx + side * 0.14, ry + 0.04, rz + 0.28]], r: 0.022, seg: 4, material: 'dark', tag });
  }
  if (detailed) box(g, [rx - 0.04, ry - 0.03, rz + 0.26], [rx + 0.04, ry + 0.02, rz + 0.31], 'steel', tag);
}

/**
 * Heavy launcher turntable (slew bearing ring with gear teeth, welded A-frame
 * trunnion cheeks, bearing caps, forward hydraulic ram clevises & hoses),
 * armored 6-tube rocket launcher pod (recessed circular composite launch cells,
 * rear blast nozzles & deflector louvers, livery-matched structural rails,
 * reinforced underside belly ribs, umbilical conduits & hazard markings), and
 * multi-station lathed tactical rocket warhead nose cone.
 */
export function dressArtilleryLauncher(base, boxPart, rocket, pod, tubes, front, rear, detailed) {
  const [px, py, pz] = pod.pivot;
  const y0 = py - 0.7, y1 = py + 0.7;

  // --- Turntable / Slew Ring (`base`, tag: 'turntable') ---
  {
    const g = base.rounds, tag = 'turntable';
    g.lathe({
      at: [px, 1.20, pz], axis: 'y', seg: 12, tag, material: 'gunmetal',
      profile: [
        [0.00, 0, 0.8, 'dark'], [0.00, 0.88, 0.9, 'dark'],
        [0.08, 0.88, 1, 'steel'], [0.15, 0.82, 1, 'gunmetal'],
        [0.22, 0.84, 1, 'gunmetal'], [0.23, 0, 0.8, 'dark'],
      ],
    });
    const teeth = detailed ? 8 : 6;
    for (let i = 0; i < teeth; i++) {
      const a = i * Math.PI * 2 / teeth;
      const c = Math.cos(a), s = Math.sin(a);
      const r0 = 0.80, r1 = 0.89, w = 0.052;
      const pt = (r, o) => [pz + c * r - s * o, px + s * r + c * o];
      panel(g, 'y', [pt(r0, -w), pt(r1, -w * 0.6), pt(r1, w * 0.6), pt(r0, w)], [1.27, 1.35], 'dark', tag);
    }
    box(g, [px - 1.18, 1.26, pz - 0.24], [px + 1.18, 1.44, pz + 0.24], 'drab', tag);
    box(g, [px - 0.98, 1.26, 1.54], [px + 0.98, 1.40, pz - 0.16], 'dark', tag);
    g.lathe({
      at: [px, 1.40, pz - 0.56], axis: 'y', seg: 6, tag, material: 'gunmetal',
      profile: [[0, 0], [0, 0.18], [0.16, 0.18], [0.18, 0, 1, 'dark']],
    });
    for (const side of [-1, 1]) {
      const [c0, c1] = pair(side, 1.02, 1.20);
      panel(g, 'x', [
        [1.40, pz - 0.42], [1.40, pz + 0.24],
        [py + 0.16, pz + 0.18], [py + 0.16, pz - 0.18],
      ], [c0, c1], 'paint', tag);
      g.lathe({
        at: [px + side * 1.18, py, pz], axis: 'x', dir: side, seg: 8, tag, material: 'gunmetal',
        profile: [[0, 0], [0, 0.21], [0.06, 0.21], [0.08, 0.14, 1, 'steel'], [0.09, 0, 1, 'dark']],
      });
      const rx = side * 0.92;
      box(g, [rx - 0.09, 1.28, 1.56], [rx + 0.09, 1.44, 1.80], 'gunmetal', tag);
      g.tube({
        points: [[side * 0.18, 1.44, pz - 0.54], [rx, 1.42, 1.68]],
        r: 0.022, seg: 4, caps: false, material: 'rubber', tag,
      });
    }
  }

  // --- Rocket Launcher Pod (`boxPart`, pivot: pod.pivot) ---
  {
    const g = boxPart.rounds;
    // Livery-painted structural corner rails & lifting tabs (keeps desert/woodland camo bold at 150 m!).
    for (const side of [-1, 1]) {
      const [x0, x1] = pair(side, 0.96, 1.03);
      box(g, [x0, y0 - 0.02, front + 0.04], [x1, y0 + 0.08, rear - 0.04], 'panel');
      box(g, [x0, y1 - 0.07, front + 0.04], [x1, y1 + 0.02, rear - 0.04], 'panel');
      // Hazard blast-zone warning plates on rear lower flanks (clear of recog band at py ± 0.1).
      const [hz0, hz1] = pair(side, 0.995, 1.032);
      box(g, [hz0, y0 + 0.12, rear - 0.44], [hz1, y0 + 0.28, rear - 0.18], 'hazard');
      // External fire-control umbilical wiring conduit along lower flank.
      g.tube({
        points: [[side * 1.025, y0 + 0.14, rear - 0.30], [side * 1.025, y0 + 0.14, front + 0.24]],
        r: 0.020, seg: 4, caps: false, material: 'dark',
      });
      // Underside hydraulic elevation ram clevis bracket at [±0.92, 1.50, 0.78].
      const rx = side * 0.92;
      box(g, [rx - 0.08, y0 - 0.05, 0.64], [rx + 0.08, y0 + 0.08, 0.92], 'gunmetal');
      // Top lifting lug tabs at front & rear corners (clear of top recog panel at x = -0.8..0.8).
      for (const z of [front + 0.24, rear - 0.24]) {
        box(g, [side * 0.92 - 0.025, y1, z - 0.06], [side * 0.92 + 0.025, y1 + 0.075, z + 0.06], 'steel');
      }
      if (detailed) {
        for (const z of [front + 0.70, front + 1.90, rear - 0.60]) {
          g.disc({ at: [side * 1.032, y0 + 0.03, z], normal: [side, 0, 0], r: 0.026, seg: 5, material: 'steel' });
        }
      }
    }
    // Front & rear armored muzzle/blast lip frames (flush at z = front so muzzle tip pin stays 0.000!).
    box(g, [px - 1.02, y0 - 0.02, front], [px + 1.02, y0 + 0.06, front + 0.10], 'gunmetal');
    box(g, [px - 1.02, y1 - 0.06, front], [px + 1.02, y1 + 0.02, front + 0.10], 'gunmetal');
    box(g, [px - 1.02, y0 - 0.02, rear - 0.10], [px + 1.02, y0 + 0.06, rear], 'gunmetal');
    box(g, [px - 1.02, y1 - 0.06, rear - 0.10], [px + 1.02, y1 + 0.02, rear], 'gunmetal');
    // Six circular composite launch tubes inside the front cells + rear exhaust nozzles!
    const frontSeg = detailed ? 8 : 6;
    const rearSeg = 6;
    for (const [tx, ty] of tubes) {
      const cx = px + tx, cy = py + ty;
      g.lathe({
        at: [cx, cy, front + 0.60], axis: 'z', dir: -1, seg: frontSeg, material: 'gunmetal',
        profile: [
          [0.00, 0.185, 0.6, 'dark'],
          [0.57, 0.194, 1.0, 'steel'],
          [0.60, 0.194, 1.0, 'gunmetal'],
          [0.60, 0.156, 1.0, 'exhaust'],
          [0.04, 0, 0.45, 'exhaust'],
        ],
      });
      g.lathe({
        at: [cx, cy, rear - 0.22], axis: 'z', dir: 1, seg: rearSeg, material: 'gunmetal',
        profile: [
          [0.00, 0.18, 0.6, 'dark'],
          [0.22, 0.19, 1.0, 'gunmetal'],
          [0.22, 0.152, 0.9, 'exhaust'],
          [0.04, 0, 0.45, 'exhaust'],
        ],
      });
    }
    // Full-row rear blast deflector louvers across upper and lower exhaust rows.
    for (const ty of [0.3, -0.3]) {
      box(g, [px - 0.82, py + ty - 0.025, rear - 0.06], [px + 0.82, py + ty + 0.025, rear - 0.005], 'dark');
    }
    // Pod underside structural belly frame (longitudinal skid rails + cross ribs, super visible when elevated!).
    for (const x of [-0.56, 0.56]) {
      box(g, [x - 0.055, y0 - 0.04, front + 0.18], [x + 0.055, y0 + 0.01, rear - 0.18], 'drab');
    }
    for (const z of [front + 0.90, rear - 0.90]) {
      box(g, [px - 0.86, y0 - 0.035, z - 0.06], [px + 0.86, y0 + 0.01, z + 0.06], 'gunmetal');
    }
  }

  // --- Detailed Rocket Warhead Nose Cone (`rocket`, instanced 6x inside loaded tubes) ---
  // Positioned forward to sit 2 cm inside `front` so the bright ogives glint cleanly in hero view
  // (no red/orange `marking` so EAST top-down badge mask never picks up tube interiors!).
  {
    rocket.rounds.lathe({
      at: [0, 0, 0.04], axis: 'z', dir: -1, seg: 6, material: 'missile',
      profile: [
        [0.00, 0, 0.6, 'missile'],
        [0.00, 0.136, 0.95, 'missile'],
        [0.16, 0.136, 1.0, 'hazard'],
        [0.23, 0.124, 1.0, 'missile'],
        [0.34, 0.062, 1.0, 'warhead'],
        [0.42, 0, 1.0, 'steel'],
      ],
    });
  }
}
