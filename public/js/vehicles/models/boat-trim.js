// Close-up marine trim and round hardware for the riverine assault boat
// (CB90 / SOC-R craft standard, mirroring tank-trim.js). Every detail is
// authored into its parent part's RoundSet and shares its break-away tag.
import { barrel, grabHandle, jerrycan, lamp, propeller, towShackle } from './round-parts.js';

const TAU = Math.PI * 2;
const FLOOR_TOP = 0.6;

function box(set, min, max, material, tag = null, bevel = 0) {
  set.box({ min, max, material, bevel, tag });
}

function pair(side, lo, hi) {
  return side < 0 ? [-hi, -lo] : [lo, hi];
}

/** Sculpted stainless marine horn cleat centred on the deck at `at` (long axis along `axis`). */
function mooringCleat(set, at, { axis = 'z', material = 'steel', baseMaterial = 'gunmetal', tag = null } = {}) {
  const [x, y, z] = at;
  if (axis === 'z') {
    box(set, [x - 0.032, y, z - 0.08], [x + 0.032, y + 0.018, z + 0.08], baseMaterial, tag);
    for (const dz of [-0.035, 0.035]) {
      set.tube({ points: [[x, y + 0.014, z + dz], [x, y + 0.062, z + dz]], r: 0.013, seg: 4, material, tag });
    }
    set.tube({ points: [[x, y + 0.066, z - 0.115], [x, y + 0.066, z + 0.115]], r: [0.011, 0.011], seg: 4, material, tag });
  } else {
    box(set, [x - 0.08, y, z - 0.032], [x + 0.08, y + 0.018, z + 0.032], baseMaterial, tag);
    for (const dx of [-0.035, 0.035]) {
      set.tube({ points: [[x + dx, y + 0.014, z], [x + dx, y + 0.062, z]], r: 0.013, seg: 4, material, tag });
    }
    set.tube({ points: [[x - 0.115, y + 0.066, z], [x + 0.115, y + 0.066, z]], r: [0.011, 0.011], seg: 4, material, tag });
  }
}

/** Cylindrical marine rubber fender hung vertically against the upper hull sheer (above the recog stripe). */
function hullFender(set, side, z, detailed) {
  const x = side * 1.185;
  // Hung along y = 1.03..1.33 (strictly above the y = 0.8..1.0 flank recognition band; |x| <= 1.24).
  set.lathe({
    at: [x, 1.03, z], axis: 'y', seg: detailed ? 6 : 5, material: 'rubber',
    profile: [
      [0, 0, 0.8, 'dark'], [0.025, 0.052, 0.95, 'rubber'], [0.06, 0.058, 1, 'rubber'],
      [0.24, 0.058, 1, 'rubber'], [0.275, 0.052, 0.95, 'rubber'], [0.30, 0, 0.8, 'dark'],
    ],
  });
  set.tube({ points: [[x, 1.31, z], [side * 1.14, 1.39, z]], r: 0.011, seg: 4, material: 'canvas' });
}

/** Caged marine deck floodlight/headlight facing -Z. */
function cagedFloodlight(set, at, { r = 0.072, tag = null, detailed = true } = {}) {
  const [x, y, z] = at;
  box(set, [x - 0.042, y - 0.078, z - 0.028], [x + 0.042, y - 0.052, z + 0.042], 'gunmetal', tag);
  set.tube({ points: [[x, y - 0.056, z + 0.01], [x, y - 0.01, z + 0.01]], r: 0.015, seg: 4, material: 'gunmetal', tag });
  set.lathe({
    at: [x, y, z + 0.062], axis: 'z', dir: -1, seg: 8, material: 'dark', tag,
    profile: [
      [0, 0, 0.7], [0.02, r * 1.04, 1], [0.11, r * 1.04, 1],
      [0.125, r * 0.86, 1, 'head'], [0.138, 0, 1, 'head'],
    ],
  });
  if (detailed) {
    for (const dy of [-0.030, 0.030]) {
      box(set, [x - r * 0.88, y + dy - 0.006, z - 0.084], [x + r * 0.88, y + dy + 0.006, z - 0.074], 'steel', tag);
    }
  }
}

/**
 * Dress the boat hull (`boat-hull`): sleek faceted V-hull bow cheek armor &
 * chine spray rails (mirroring tank-trim.js paintShoulder), heavy rub-strake,
 * cylindrical fenders, cleats, exposed foredeck floodlights, tapered armored
 * gun-tub coaming & pulpit rail, non-slip ribbed deck plates, sculpted helm
 * console, cushioned benches, life ring buoy, stowage lockers, jerrycan, ammo
 * crates, and tubular aft grab rails.
 */
export function dressHull(hull, seats, detailed) {
  const set = hull.rounds;

  // --- 1. Sharp Faceted V-Hull Bow Prow, Cheek Fairings, Spray Rails & Rub-Strake ---
  // Sloped armored stem cutwater & raised V-hull keel wedge along the bow prow (z = -3.41..-2.18).
  set.prism({
    axis: 'x',
    polygon: [[0.20, -2.18], [0.82, -3.26], [1.46, -3.41], [1.60, -3.41], [1.60, -3.02], [0.60, -2.18]],
    range: [-0.14, 0.14], bevel: 0.015, material: 'dark',
  });
  // Non-slip armored bow foredeck cap forward of the gun tub (z = -3.40..-2.84, y = 1.46..1.60).
  set.prism({
    axis: 'y',
    polygon: [[-3.40, -0.16], [-3.08, -0.64], [-2.84, -0.84], [-2.84, 0.84], [-3.08, 0.64], [-3.40, 0.16]],
    range: [1.46, 1.60], bevel: 0, material: 'gunmetal',
  });
  // V-shaped heavy rubber bow push-knee bumper right at the stem nose (z >= -3.44).
  box(set, [-0.15, 0.96, -3.44], [0.15, 1.56, -3.33], 'rubber');
  // Bow tow shackle / eye under the push-knee (hazard yellow loop, Tank style).
  towShackle(set, [0, 1.18, -3.39], { dir: -1, width: 0.14, drop: 0.09, reach: 0.095, r: 0.024, seg: 4, material: 'hazard', bracketMaterial: 'dark' });
  // Central bow headlamp matching emitters.lights 'head' anchor [0, 1.5, -3.3].
  lamp(set, [0, 1.50, -3.34], { axis: 'z', dir: -1, r: 0.078, lens: 'head', bezel: 'dark', seg: 8 });

  for (const side of [-1, 1]) {
    // Sleek 3-panel faceted V-hull bow armor flanks & raised foredeck shoulders (z = -3.40..-2.18),
    // cleanly replacing the stepped bow voxels while meeting the full-beam hull wall at z=-2.20
    // (staying completely ahead of the z=-1.90 bow flank roundel!).
    // Panel A: Sharp forward stem prow (z = -3.40..-3.06, x = 0.16 -> 0.66, y = 0.88..1.58).
    set.prism({
      axis: 'y',
      polygon: [[-3.40, side * 0.16], [-3.06, side * 0.66], [-3.06, side * 0.12], [-3.36, side * 0.04]],
      range: [0.88, 1.58], bevel: 0, material: 'paint',
    });
    set.prism({
      axis: 'y',
      polygon: [[-3.32, side * 0.14], [-3.06, side * 0.56], [-3.06, side * 0.08], [-3.28, side * 0.02]],
      range: [0.70, 0.89], bevel: 0, material: 'dark',
    });
    // Panel B: Fore bow flare cheek (z = -3.08..-2.64, x = 0.64 -> 1.02, y = 0.64..1.58).
    set.prism({
      axis: 'y',
      polygon: [[-3.08, side * 0.64], [-2.64, side * 1.02], [-2.64, side * 0.60], [-3.06, side * 0.12]],
      range: [0.64, 1.58], bevel: 0, material: 'paint',
    });
    set.prism({
      axis: 'y',
      polygon: [[-3.06, side * 0.56], [-2.64, side * 0.90], [-2.64, side * 0.34], [-3.06, side * 0.08]],
      range: [0.46, 0.66], bevel: 0, material: 'dark',
    });
    // Panel C: Mid-bow shoulder flare joining full beam at z=-2.18 (x = 1.00 -> 1.20, y = 0.44..1.56 stepping to 1.40).
    set.prism({
      axis: 'y',
      polygon: [[-2.66, side * 1.00], [-2.40, side * 1.16], [-2.40, side * 0.60], [-2.66, side * 0.60]],
      range: [0.56, 1.58], bevel: 0, material: 'paint',
    });
    set.prism({
      axis: 'y',
      polygon: [[-2.42, side * 1.15], [-2.18, side * 1.202], [-2.18, side * 0.60], [-2.42, side * 0.60]],
      range: [0.56, 1.40], bevel: 0, material: 'paint',
    });
    set.prism({
      axis: 'y',
      polygon: [[-2.66, side * 0.90], [-2.18, side * 1.12], [-2.18, side * 0.40], [-2.66, side * 0.34]],
      range: [0.22, 0.58], bevel: 0, material: 'dark',
    });

    // Lower V-hull chine spray rail running cleanly along the exact faceted bow chine to transom!
    set.sweep({
      points: [
        [side * 0.22, 0.86, -3.28],
        [side * 0.62, 0.66, -3.02],
        [side * 0.96, 0.56, -2.62],
        [side * 1.18, 0.54, -2.18],
        [side * 1.21, 0.56, 2.98],
      ],
      round: true, w: 0.064, h: 0.056, sides: 4, bend: 0, material: 'dark',
    });
    // Heavy D-profile rubber rub-strake hugging the exact 3-panel bow sheer contour (|x| <= 1.24).
    set.sweep({
      points: [
        [side * 0.16, 1.50, -3.38],
        [side * 0.66, 1.50, -3.06],
        [side * 1.02, 1.48, -2.64],
        [side * 1.18, 1.44, -2.40],
        [side * 1.205, 1.32, -2.18],
        [side * 1.205, 1.32, 2.98],
      ],
      round: true, w: 0.070, h: 0.11, sides: 5, bend: 0, across: [1, 0, 0], material: 'rubber',
    });
    // Steel rub-strake clamping straps & upper hull armor rivets.
    if (detailed) {
      for (const z of [-1.85, -1.05, -0.15, 0.75, 1.65, 2.55]) {
        const [x0, x1] = pair(side, 1.185, 1.242);
        box(set, [x0, 1.26, z - 0.024], [x1, 1.38, z + 0.024], 'gunmetal');
      }
      for (const z of [-1.5, -0.8, 0.0, 0.8, 1.6, 2.4]) {
        set.disc({ at: [side * 1.208, 1.12, z], normal: [side, 0, 0], r: 0.024, seg: 6, material: 'steel' });
      }
    }
    // 3 cylindrical marine hull fenders per side (hung neatly above the y=0.8..1.0 recog band).
    for (const z of [-0.55, 0.85, 2.20]) hullFender(set, side, z, detailed);

    // Armored gunwale coaming cap strip along the cockpit rim (anodized gunmetal marine trim).
    const [gx0, gx1] = pair(side, 0.99, 1.19);
    box(set, [gx0, 1.385, -2.02], [gx1, 1.425, 2.94], 'gunmetal');

    // Mooring horn cleats: foredeck bow shoulder & stern quarter.
    mooringCleat(set, [side * 0.96, 1.60, -2.32], { axis: 'z' });
    mooringCleat(set, [side * 1.07, 1.42, 2.74], { axis: 'z' });

    // Exposed foredeck bow caged floodlights mounted clearly outboard of the gun tub (v0-small-reference look!).
    cagedFloodlight(set, [side * 0.88, 1.68, -2.62], { r: 0.068, detailed });

    // Sleek tubular bow pulpit guard rail curving around the foredeck gunwale (y <= 1.82).
    const railPts = [
      [side * 1.08, 1.54, -2.14],
      [side * 1.08, 1.81, -2.14],
      [side * 0.94, 1.81, -2.66],
      [side * 0.56, 1.81, -3.14],
      [side * 0.56, 1.56, -3.14],
    ];
    set.sweep({ points: railPts, round: true, w: 0.044, h: 0.044, sides: 4, bend: 0.06, material: 'gunmetal', tag: 'rail' });
    set.tube({ points: [[side * 0.94, 1.56, -2.66], [side * 0.94, 1.81, -2.66]], r: 0.018, seg: 4, material: 'gunmetal', tag: 'rail' });

    // Sleek tubular stainless-steel aft grab rails (replacing the chunky 0.2m voxel girders!).
    const rx = side * 1.09;
    set.sweep({
      points: [[rx, 1.42, 0.56], [rx, 1.86, 0.62], [rx, 1.86, 2.54], [rx, 1.42, 2.58]],
      round: true, w: 0.054, h: 0.054, sides: 5, bend: 0.08, material: 'steel', tag: 'rail',
    });
    set.tube({ points: [[rx, 1.64, 0.60], [rx, 1.64, 2.56]], r: 0.016, seg: 4, material: 'gunmetal', tag: 'rail' });
    for (const sz of [1.22, 1.92]) {
      set.tube({ points: [[rx, 1.42, sz], [rx, 1.86, sz]], r: 0.021, seg: 4, material: 'steel', tag: 'rail' });
    }
    if (detailed) {
      for (const sz of [0.56, 1.22, 1.92, 2.58]) {
        box(set, [rx - 0.036, 1.418, sz - 0.036], [rx + 0.036, 1.442, sz + 0.036], 'gunmetal', 'rail');
      }
    }

    // Stern transom tail lamps (matching emitters.lights 'tail' anchors [±1.1, 1.3, 3.05]) & tow rings.
    set.tube({ points: [[side * 1.10, 1.30, 2.96], [side * 1.10, 1.30, 3.02]], r: 0.066, seg: 6, material: 'dark' });
    lamp(set, [side * 1.10, 1.30, 3.01], { axis: 'z', dir: 1, r: 0.055, lens: 'tail', bezel: 'dark', seg: 8 });
    towShackle(set, [side * 0.94, 0.96, 2.98], { dir: 1, width: 0.13, drop: 0.08, reach: 0.085, r: 0.022, seg: 4, material: 'hazard', bracketMaterial: 'dark' });
  }

  // --- 2. Curved / Faceted Armored Bow Gun Tub Coaming & Pintle Pedestal ---
  set.prism({
    axis: 'y',
    polygon: [[-3.02, -0.58], [-3.02, 0.58], [-2.88, 0.58], [-2.88, -0.58]],
    range: [1.56, 1.80], bevel: 0, material: 'paint',
  });
  for (const side of [-1, 1]) {
    set.prism({
      axis: 'y',
      polygon: [[-3.02, side * 0.54], [-2.84, side * 0.76], [-2.70, side * 0.70], [-2.88, side * 0.50]],
      range: [1.56, 1.80], bevel: 0, material: 'paint',
    });
    const [cx0, cx1] = pair(side, 0.62, 0.76);
    // Tapered gun-tub side cheeks sloping gracefully down toward the cockpit deck at z=-1.98!
    set.prism({
      axis: 'x',
      polygon: [[1.56, -2.84], [1.80, -2.84], [1.80, -2.18], [1.56, -2.00]],
      range: [cx0, cx1], bevel: 0, material: 'paint',
    });
    box(set, [cx0 - 0.01, 1.78, -2.84], [cx1 + 0.01, 1.82, -2.18], 'gunmetal');
  }
  box(set, [-0.60, 1.78, -3.03], [0.60, 1.82, -2.87], 'gunmetal');
  // Cylindrical armored pintle pedestal column with bolted deck flange & stiffening gussets.
  set.lathe({
    at: [0, FLOOR_TOP, -2.75], axis: 'y', seg: 10, material: 'gunmetal',
    profile: [
      [0, 0], [0, 0.22], [0.06, 0.22], [0.12, 0.105], [0.94, 0.095], [1.02, 0.135], [1.04, 0],
    ],
  });
  for (const side of [-1, 1]) {
    set.prism({
      axis: 'x',
      polygon: [[FLOOR_TOP + 0.04, -2.75], [FLOOR_TOP + 0.34, -2.75], [FLOOR_TOP + 0.04, -2.53]],
      range: [side * 0.04 - 0.018, side * 0.04 + 0.018], material: 'dark',
    });
  }

  // --- 3. Non-Slip Ribbed Deck Plates, Bilge Hatch & Scuppers ---
  for (const x of [-0.76, -0.46, -0.16, 0.16, 0.46, 0.76]) {
    box(set, [x - 0.035, FLOOR_TOP, -1.92], [x + 0.035, FLOOR_TOP + 0.022, 2.70], 'dark');
  }
  for (const z of [-1.72, -1.32, -0.25, 0.15, 0.55, 0.95, 1.35, 2.25]) {
    box(set, [-0.88, FLOOR_TOP, z - 0.04], [0.88, FLOOR_TOP + 0.018, z + 0.04], 'gunmetal');
  }
  box(set, [-0.36, FLOOR_TOP, 0.52], [0.36, FLOOR_TOP + 0.032, 1.24], 'gunmetal');
  if (detailed) {
    box(set, [-0.06, FLOOR_TOP + 0.030, 1.09], [0.06, FLOOR_TOP + 0.044, 1.14], 'steel');
  }

  // --- 4. Amidships Helm Console (strictly within x[-1.0, 0.2], y<=1.60, z[-1.0, -0.6] for @cockpits!) ---
  box(set, [-0.98, FLOOR_TOP, -0.99], [0.19, 1.36, -0.61], 'interior');
  box(set, [-0.82, 0.74, -1.005], [0.02, 1.18, -0.975], 'dark');
  for (const y of [0.80, 0.90, 1.00, 1.10]) {
    box(set, [-0.78, y, -1.015], [-0.02, y + 0.028, -0.99], 'gunmetal');
  }
  // Sloped armored instrument binnacle & glare shield hood (y = 1.35..1.58, z = -0.99..-0.61).
  set.prism({
    axis: 'x',
    polygon: [[1.35, -0.99], [1.58, -0.96], [1.58, -0.78], [1.46, -0.61], [1.35, -0.61]],
    range: [-0.98, 0.19], bevel: 0, material: 'dark',
  });
  // Glowing tactical radar/sonar MFD screen facing the helmsman (+Z).
  box(set, [-0.62, 1.36, -0.64], [-0.18, 1.54, -0.60], 'gunmetal');
  box(set, [-0.58, 1.39, -0.615], [-0.22, 1.52, -0.596], 'screen');
  // Twin round marine instrument dials (tachometer & depth/knot gauge) left of MFD.
  for (const gx of [-0.84, -0.71]) {
    set.lathe({
      at: [gx, 1.44, -0.62], axis: 'z', dir: 1, seg: 6, material: 'steel',
      profile: [[0, 0.052], [0.024, 0.052], [0.024, 0.042, 1, 'dark'], [0.016, 0, 0.8, 'dark']],
    });
    if (detailed) {
      box(set, [gx - 0.005, 1.438, -0.604], [gx + 0.030, 1.450, -0.595], 'hazard');
    }
  }
  // Domed marine magnetic compass binnacle on starboard top of console (y <= 1.59).
  set.lathe({
    at: [0.02, 1.48, -0.76], axis: 'y', seg: 6, material: 'dark',
    profile: [[0, 0], [0, 0.085], [0.045, 0.085], [0.075, 0.062, 1, 'screen'], [0.105, 0, 1, 'dark']],
  });
  if (detailed) {
    for (let i = 0; i < 4; i++) {
      box(set, [-0.90 + i * 0.075, 1.24, -0.62], [-0.86 + i * 0.075, 1.285, -0.595], i === 0 ? 'marking' : 'hazard');
    }
  }
  grabHandle(set, [-0.08, 1.44, -0.62], [0.16, 1.44, -0.62], { standoff: [0, 0.02, 0.065], r: 0.014, seg: 4, bend: 0, material: 'steel' });
  // Tactical marine radio unit & handset mounted on port flank of console.
  box(set, [-1.01, 1.06, -0.84], [-0.94, 1.28, -0.64], 'dark');
  set.tube({ points: [[-0.99, 1.12, -0.68], [-1.02, 1.05, -0.67], [-0.98, 1.04, -0.74]], r: 0.011, seg: 4, material: 'rubber' });
  // Steering column shaft entering the helm console behind steering pivot [-0.4, 1.5, -0.6].
  set.tube({ points: [[-0.40, 1.42, -0.74], [-0.40, 1.48, -0.61]], r: 0.036, seg: 6, material: 'gunmetal' });

  // --- 5. Starboard Dual Marine Throttle / Shift Quadrant Pedestal ---
  box(set, [0.20, FLOOR_TOP, -0.79], [0.58, 1.04, -0.41], 'gunmetal');
  box(set, [0.24, 1.03, -0.74], [0.52, 1.11, -0.46], 'steel');
  for (const [lx, zTop, knobMat] of [[0.32, -0.66, 'marking'], [0.44, -0.62, 'dark']]) {
    box(set, [lx - 0.016, 1.105, -0.70], [lx + 0.016, 1.118, -0.50], 'dark');
    set.tube({ points: [[lx, 1.09, -0.58], [lx, 1.27, zTop]], r: 0.013, seg: 4, material: 'steel' });
    set.sphere({ at: [lx, 1.285, zTop - 0.008], r: 0.028, seg: 6, rings: 4, material: knobMat });
  }
  // Red marine fire extinguisher clipped to starboard forward bulkhead.
  set.lathe({
    at: [0.84, FLOOR_TOP + 0.04, -0.64], axis: 'y', seg: 6, material: 'marking',
    profile: [[0, 0], [0, 0.075], [0.34, 0.075], [0.40, 0.045], [0.44, 0.025, 1, 'brass'], [0.48, 0]],
  });

  // --- 6. Cushioned Aft Troop Benches, Backrests & Under-Bench Stowage Lockers ---
  for (const id of ['rear-left', 'rear-right']) {
    const [sx, sy, sz] = seats[id];
    const x0 = sx - 0.38, x1 = sx + 0.38;
    box(set, [x0 + 0.02, FLOOR_TOP, sz - 0.27], [x1 - 0.02, sy - 0.19, sz + 0.27], 'gunmetal');
    box(set, [x0 + 0.10, FLOOR_TOP + 0.05, sz - 0.28], [x1 - 0.10, sy - 0.24, sz - 0.265], 'dark');
    if (detailed) box(set, [sx - 0.05, sy - 0.26, sz - 0.288], [sx + 0.05, sy - 0.22, sz - 0.27], 'steel');
    box(set, [x0, sy - 0.19, sz - 0.30], [x1, sy - 0.08, sz + 0.30], 'seat');
    for (const dx of [-0.20, 0.20]) {
      box(set, [sx + dx - 0.022, sy - 0.195, sz - 0.306], [sx + dx + 0.022, sy - 0.075, sz + 0.306], 'dark');
    }
    set.prism({
      axis: 'x',
      polygon: [[sy - 0.10, sz + 0.26], [sy + 0.42, sz + 0.34], [sy + 0.44, sz + 0.46], [sy - 0.10, sz + 0.38]],
      range: [x0, x1], bevel: 0, material: 'seat',
    });
    set.sweep({
      points: [[x0 + 0.04, FLOOR_TOP, sz + 0.42], [x0 + 0.04, sy + 0.46, sz + 0.42], [x1 - 0.04, sy + 0.46, sz + 0.42], [x1 - 0.04, FLOOR_TOP, sz + 0.42]],
      round: true, w: 0.036, h: 0.036, sides: 4, bend: 0.04, material: 'gunmetal',
    });
  }

  // --- 7. Marine Life Ring Buoy, Tactical Stowage Locker, Ammo Boxes & Jerrycan ---
  const lr = [0.95, 1.08, 0.62];
  set.torus({ at: lr, axis: 'x', R: 0.20, r: 0.050, seg: 12, tube: 6, material: 'marking', tag: 'lifering' });
  for (const [dy, dz, sy, sz] of [[0.20, 0, 0.058, 0.042], [-0.20, 0, 0.058, 0.042], [0, 0.20, 0.042, 0.058], [0, -0.20, 0.042, 0.058]]) {
    box(set, [lr[0] - 0.055, lr[1] + dy - sy, lr[2] + dz - sz], [lr[0] + 0.055, lr[1] + dy + sy, lr[2] + dz + sz], 'ring', 'lifering');
  }
  // Aft center tactical stowage locker against transom splashwell (tag: 'locker').
  box(set, [-0.46, FLOOR_TOP, 2.38], [0.46, 0.96, 2.76], 'gunmetal', 'locker');
  box(set, [-0.48, 0.92, 2.36], [0.48, 0.98, 2.78], 'dark', 'locker');
  for (const lx of [-0.26, 0.26]) {
    box(set, [lx - 0.03, FLOOR_TOP + 0.02, 2.365], [lx + 0.03, 0.985, 2.785], 'rubber', 'locker');
    if (detailed) box(set, [lx - 0.045, 0.86, 2.355], [lx + 0.045, 0.91, 2.38], 'steel', 'locker');
  }
  // Detailed military jerrycan in starboard rack (tag: 'jerrycan').
  jerrycan(set, [0.76, FLOOR_TOP, 0.08], { width: 0.34, height: 0.46, depth: 0.19, material: 'canvas', tag: 'jerrycan' });
  if (detailed) box(set, [0.58, FLOOR_TOP + 0.16, -0.025], [0.94, FLOOR_TOP + 0.21, 0.185], 'dark', 'jerrycan');
  // Detailed stacked .50 cal ammo crates on forward deck (tag: 'ammo').
  box(set, [-0.46, FLOOR_TOP, -1.82], [-0.04, 0.86, -1.42], 'gunmetal', 'ammo');
  box(set, [-0.48, 0.83, -1.84], [-0.02, 0.88, -1.40], 'dark', 'ammo');
  box(set, [-0.45, 0.72, -1.83], [-0.05, 0.76, -1.41], 'hazard', 'ammo');
  grabHandle(set, [-0.34, 0.88, -1.62], [-0.16, 0.88, -1.62], { standoff: [0, 0.045, 0], r: 0.012, seg: 4, bend: 0, material: 'steel', tag: 'ammo' });

  // --- 8. Stern Splashwell, Hydraulic Outboard Steering Linkage & Fuel Rigging Hoses ---
  set.tube({ points: [[-0.68, 1.05, 2.98], [0.68, 1.05, 2.98]], r: 0.022, seg: 5, material: 'steel' });
  for (const side of [-1, 1]) {
    set.lathe({
      at: [side * 0.50, 1.05, 2.92], axis: 'z', dir: 1, seg: 6, material: 'rubber',
      profile: [[0, 0], [0, 0.055], [0.14, 0.032], [0.14, 0]],
    });
    // Arched flexible rigging/fuel hose bundle connecting transom grommet to each outboard front!
    set.tube({
      points: [[side * 0.32, 1.24, 2.86], [side * 0.38, 1.38, 2.99], [side * 0.46, 1.28, 3.06]],
      r: 0.020, seg: 4, material: 'rubber',
    });
  }
}

/**
 * Build the upgraded tactical marine canopy (`boat-canopy`), including slanted
 * armored windscreen with glass & wipers, tubular roll-cage frame, crisp roof
 * air-recognition plate + circular roundel, aft radar/nav arch (100% clear of
 * the roof recognition panel!), compact radome, red/green port-starboard nav
 * lights, tucked spotlight & swept-back whips.
 * HARD INVARIANT: every vertex stays strictly at y <= 2.42 (Iron Bridge clearance!).
 */
export function buildCanopyRound(canopy, detailed) {
  const set = canopy.rounds;
  const rTag = 'roof', wTag = 'windscreen';

  // --- 1. Tubular Tactical Canopy Frame & Slanted Windscreen A-Pillars ---
  for (const side of [-1, 1]) {
    const px = side * 0.93;
    set.sweep({
      points: [
        [px, 1.42, -1.04],
        [px, 2.22, -0.84],
        [px, 2.22, 0.34],
        [px, 1.42, 0.34],
      ],
      round: true, w: 0.088, h: 0.088, sides: 6, bend: 0.10, material: 'gunmetal', tag: rTag,
    });
    set.tube({ points: [[px, 1.88, 0.34], [px, 2.22, 0.02]], r: 0.028, seg: 4, material: 'dark', tag: rTag });
    if (detailed) {
      box(set, [px - 0.055, 1.42, 0.285], [px + 0.055, 1.45, 0.395], 'gunmetal', rTag);
      box(set, [px - 0.055, 1.42, -1.095], [px + 0.055, 1.45, -0.985], 'gunmetal', rTag);
    }
    grabHandle(set, [side * 0.85, 2.16, -0.62], [side * 0.85, 2.16, 0.14], { standoff: [-side * 0.04, -0.05, 0], r: 0.015, seg: 4, bend: 0, material: 'steel', tag: rTag });
  }

  // --- 2. Slanted Armored Windscreen Frame, Glass Pane & Dual Wipers ---
  box(set, [-0.95, 1.54, -1.05], [0.95, 1.63, -0.94], 'dark', wTag);
  box(set, [-0.95, 2.13, -0.92], [0.95, 2.22, -0.80], 'gunmetal', wTag);
  set.tube({ points: [[0, 1.58, -0.99], [0, 2.17, -0.86]], r: 0.026, seg: 4, material: 'dark', tag: wTag });
  // Thin slanted transparent windscreen glass pane (never skinned; crisp 2 cm thickness!).
  set.prism({
    axis: 'x',
    polygon: [[1.61, -0.985], [2.15, -0.865], [2.15, -0.842], [1.61, -0.962]],
    range: [-0.88, 0.88], bevel: 0, material: 'glass', tag: wTag,
  });
  for (const wx of [-0.46, 0.44]) {
    set.tube({ points: [[wx - 0.14, 1.62, -1.005], [wx + 0.18, 1.78, -0.97]], r: 0.011, seg: 4, material: 'dark', tag: wTag });
  }

  // --- 3. Armored Canopy Roof with Crisp Air-Recognition Panel & Roundel ---
  // Bold 18 cm roof canopy cap in team recognition colour (exact x[-1,1], z[-1.2,0.4] top footprint!).
  box(set, [-1.00, 2.20, -1.20], [1.00, 2.38, 0.40], 'recog', rTag);
  set.disc({ at: [0, 2.382, -0.40], normal: [0, 1, 0], r: 0.40, inner: 0.20, seg: 18, material: 'ring', tag: rTag });
  set.disc({ at: [0, 2.383, -0.40], normal: [0, 1, 0], r: 0.20, seg: 16, material: 'roundel', tag: rTag });
  if (detailed) {
    box(set, [-0.06, 2.18, -0.50], [0.06, 2.202, -0.38], 'head', rTag);
  }

  // --- 4. Tactical Aft Radar/Nav Arch, Low-Profile Radome, Nav Lights, Spotlight & Whips ---
  // Mounted strictly aft of z=0.40 (zero overlap on roof air-recognition panel!) and y <= 2.42!
  set.sweep({
    points: [
      [-0.92, 2.20, 0.36],
      [-0.86, 2.34, 0.62],
      [0.86, 2.34, 0.62],
      [0.92, 2.20, 0.36],
    ],
    round: true, w: 0.056, h: 0.056, sides: 5, bend: 0.07, material: 'gunmetal', tag: rTag,
  });
  // Low-profile marine radar dome centred at z=0.63 (r=0.20 -> front at z=0.43, 100% clear of roof!).
  set.lathe({
    at: [0, 2.33, 0.63], axis: 'y', seg: 12, material: 'radome', tag: rTag,
    profile: [
      [0, 0, 0.7, 'dark'], [0, 0.12, 0.85, 'dark'], [0.025, 0.20, 1, 'radome'],
      [0.070, 0.20, 1, 'radome'], [0.088, 0, 1, 'radome'],
    ],
  });
  // All-round white stern/anchor strobe beacon tucked behind the radome (y <= 2.41).
  set.tube({ points: [[0, 2.34, 0.63], [0, 2.34, 0.86]], r: 0.015, seg: 4, material: 'gunmetal', tag: rTag });
  set.lathe({
    at: [0, 2.33, 0.86], axis: 'y', seg: 6, material: 'dark', tag: rTag,
    profile: [[0, 0], [0, 0.028], [0.030, 0.026, 1, 'strobe'], [0.072, 0.018, 1, 'strobe'], [0.076, 0, 1, 'strobe']],
  });

  // Port RED (navRed) and Starboard GREEN (navGreen) marine nav light pods on canopy brow corners!
  for (const side of [-1, 1]) {
    const lx = side * 0.99;
    box(set, [lx - 0.046, 2.22, -1.04], [lx + 0.046, 2.32, -0.82], 'dark', rTag);
    lamp(set, [lx, 2.27, -1.03], { axis: 'z', dir: -1, r: 0.036, lens: side < 0 ? 'navRed' : 'navGreen', bezel: 'gunmetal', seg: 6, tag: rTag });
    box(set, [side < 0 ? lx - 0.050 : lx + 0.040, 2.245, -1.01], [side < 0 ? lx - 0.040 : lx + 0.050, 2.295, -0.86], side < 0 ? 'navRed' : 'navGreen', rTag);
  }

  // Tucked tactical roof searchlight / spotlight on starboard-front canopy brow (y <= 2.40!).
  set.tube({ points: [[0.82, 2.24, -1.16], [0.82, 2.29, -1.24]], r: 0.018, seg: 5, material: 'gunmetal', tag: rTag });
  set.lathe({
    at: [0.82, 2.30, -1.18], axis: 'z', dir: -1, seg: 10, material: 'dark', tag: rTag,
    profile: [
      [0, 0, 0.7], [0.02, 0.092, 1], [0.13, 0.095, 1],
      [0.145, 0.078, 1, 'head'], [0.158, 0, 1, 'head'],
    ],
  });
  if (detailed) {
    for (const dy of [-0.038, 0.038]) {
      box(set, [0.735, 2.30 + dy - 0.006, -1.348], [0.905, 2.30 + dy + 0.006, -1.338], 'steel', rTag);
    }
  }

  // Twin swept-back combat whip antennas mounted on spring bases at aft arch corners (tips at y = 2.41!).
  for (const side of [-1, 1]) {
    const bx = side * 0.84;
    set.lathe({
      at: [bx, 2.28, 0.60], axis: 'z', dir: 1, seg: 6, material: 'gunmetal', tag: rTag,
      profile: [[0, 0], [0, 0.040], [0.07, 0.034], [0.13, 0.022], [0.14, 0]],
    });
    set.tube({
      points: [[bx, 2.29, 0.68], [side * 0.90, 2.37, 1.28], [side * 0.95, 2.41, 1.92]],
      r: [0.022, 0.009], seg: 4, material: 'dark', tag: rTag,
    });
  }
}

/** Build the 6-spoke stainless-steel marine destroyer steering wheel (`boat-steering`). */
export function buildSteeringWheelRound(steering, pivot) {
  const [sx, sy, sz] = pivot;
  const set = steering.rounds;
  set.torus({ at: [sx, sy, sz], axis: 'z', R: 0.185, r: 0.019, seg: 14, tube: 6, material: 'steel' });
  for (let i = 0; i < 6; i++) {
    const a = i * TAU / 6;
    set.tube({
      points: [[sx, sy, sz], [sx + Math.cos(a) * 0.18, sy + Math.sin(a) * 0.18, sz]],
      r: [0.013, 0.010], seg: 4, caps: false, material: 'steel',
    });
  }
  set.lathe({
    at: [sx, sy, sz - 0.04], axis: 'z', dir: 1, seg: 8, material: 'gunmetal',
    profile: [[0, 0], [0, 0.046], [0.068, 0.046], [0.092, 0, 1, 'brass']],
  });
  set.lathe({
    at: [sx + 0.13, sy + 0.13, sz + 0.01], axis: 'z', dir: 1, seg: 6, material: 'dark',
    profile: [[0, 0], [0, 0.018], [0.045, 0.020], [0.055, 0]],
  });
}

/**
 * Build the sculpted twin-outboard V8-300HP engine housing part (authored about
 * local [0, 0, 0], instanced twice at [±0.5, 0.8, 3.2] so both steer cleanly in
 * 1 draw call!).
 * World extent at rest: x in [±0.24..±0.76], y in [0.02..1.60], z in [2.98..3.58].
 */
export function buildOutboardRound(part, detailed) {
  const set = part.rounds;
  // Beefy sculpted upper engine cowling (beveled aerodynamic hood, y = 0.04..0.80, z = -0.17..0.38).
  set.prism({
    axis: 'x',
    polygon: [
      [0.04, -0.16], [0.66, -0.17], [0.80, -0.05], [0.80, 0.28], [0.66, 0.38], [0.10, 0.36], [0.04, 0.24],
    ],
    range: [-0.26, 0.26], bevel: 0.040, material: 'dark',
  });
  // Upper gunmetal cowling crown.
  set.prism({
    axis: 'x',
    polygon: [[0.58, -0.15], [0.78, -0.04], [0.78, 0.27], [0.64, 0.36], [0.58, 0.35]],
    range: [-0.23, 0.23], bevel: 0, material: 'gunmetal',
  });
  // Side intake louvers & hazard tactical trim stripe on both cowling cheeks.
  for (const side of [-1, 1]) {
    const [x0, x1] = pair(side, 0.248, 0.266);
    box(set, [x0, 0.48, -0.06], [x1, 0.525, 0.28], 'hazard');
    if (detailed) {
      for (const y of [0.34, 0.40, 0.58]) {
        box(set, [x0, y, 0.06], [x1, y + 0.024, 0.26], 'exhaust');
      }
    }
  }
  // Chase-view rear cowling trim: brushed steel engine badge bar, cooling slats & twin exhaust relief ports!
  box(set, [-0.18, 0.54, 0.352], [0.18, 0.585, 0.384], 'steel');
  box(set, [-0.16, 0.47, 0.356], [0.16, 0.505, 0.384], 'hazard');
  for (const ex of [-0.08, 0.08]) {
    box(set, [ex - 0.045, 0.20, 0.352], [ex + 0.045, 0.29, 0.384], 'exhaust');
  }
  if (detailed) {
    for (const y of [0.34, 0.40]) box(set, [-0.14, y, 0.354], [0.14, y + 0.022, 0.382], 'gunmetal');
  }
  grabHandle(set, [-0.10, 0.77, 0.16], [0.10, 0.77, 0.16], { standoff: [0, 0.028, 0.02], r: 0.011, seg: 4, bend: 0, material: 'steel' });

  // Transom mounting clamp bracket, swivel shaft & twin hydraulic tilt/trim pistons.
  box(set, [-0.17, -0.10, -0.22], [0.17, 0.24, -0.13], 'gunmetal');
  set.tube({ points: [[0, -0.22, -0.12], [0, 0.16, -0.12]], r: 0.044, seg: 6, material: 'steel' });
  for (const px of [-0.11, 0.11]) {
    set.tube({ points: [[px, -0.18, -0.18], [px, 0.04, -0.03]], r: 0.020, seg: 4, material: 'dark' });
  }
  box(set, [-0.04, 0.21, -0.22], [0.04, 0.27, -0.08], 'steel');

  // Streamlined hydrodynamic drive leg / midsection (y = -0.58..0.06).
  set.prism({
    axis: 'y',
    polygon: [[-0.08, 0], [0.04, -0.10], [0.22, -0.07], [0.26, 0], [0.22, 0.07], [0.04, 0.10]],
    range: [-0.58, 0.06], bevel: 0, material: 'gunmetal',
  });
  // Horizontal anti-cavitation hydrofoil plate (y = -0.39..-0.35 -> world y = 0.41..0.45, skimming the waterline!).
  set.prism({
    axis: 'y',
    polygon: [[-0.08, -0.15], [-0.08, 0.15], [0.28, 0.20], [0.35, 0.13], [0.35, -0.13], [0.28, -0.20]],
    range: [-0.39, -0.35], bevel: 0, material: 'gunmetal',
  });
  // Torpedo lower gearcase bullet (y = -0.58 -> world y = 0.22, prop shaft exits at z = +0.29).
  set.lathe({
    at: [0, -0.58, -0.10], axis: 'z', dir: 1, seg: 8, material: 'gunmetal',
    profile: [[0, 0], [0.08, 0.056], [0.20, 0.074], [0.35, 0.064, 1, 'dark'], [0.37, 0]],
  });
  // Swept lower skeg fin (bottom at local y = -0.78 -> world y = 0.02, never below keel!).
  set.prism({
    axis: 'x',
    polygon: [[-0.58, -0.02], [-0.78, 0.08], [-0.78, 0.24], [-0.58, 0.24]],
    range: [-0.020, 0.020], bevel: 0, material: 'gunmetal',
  });
}

/**
 * Build the 3-blade bronze marine propeller part (authored about [0, 0, 0],
 * instanced twice and rotated with outboard steering + spinning about local Z!).
 */
export function buildPropellerRound(part, detailed) {
  propeller(part.rounds, [0, 0, 0], {
    radius: 0.175, hubRadius: 0.048, hubLength: 0.13, blades: 3, axis: 'z',
    bladeChord: 0.068, material: 'brass', hubMaterial: 'gunmetal', seg: detailed ? 10 : 8,
  });
  part.rounds.lathe({
    at: [0, 0, 0.055], axis: 'z', dir: 1, seg: 8, material: 'brass',
    profile: [[0, 0], [0, 0.036], [0.052, 0]],
  });
}

/**
 * Build the bow gun-tub swivel yoke (`boat-bow-swivel`, yaw) and hyper-detailed
 * .50 cal HMG with curved armored shield, ribbed lathed barrel, brass belt feed,
 * canvas brass catcher bag, and spade grips (`boat-bow-hmg`, pitch & recoil).
 * HARD INVARIANT: barrel tip ends EXACTLY at `pz - bow.muzzle` (-3.75 m)!
 */
export function buildBowMountRound(swivel, hmg, bow, detailed) {
  const [px, py, pz] = bow.pivot;
  const tag = 'bow';

  // --- 1. Swivel Ring & Pintle Elevation Fork/Yoke (`boat-bow-swivel`) ---
  const sw = swivel.rounds;
  sw.lathe({
    at: [px, py - 0.50, pz], axis: 'y', seg: 12, material: 'gunmetal', tag,
    profile: [
      [0, 0], [0, 0.125], [0.18, 0.125], [0.22, 0.25, 1, 'dark'],
      [0.30, 0.25, 1, 'gunmetal'], [0.31, 0.11], [0.38, 0.11], [0.38, 0],
    ],
  });
  for (const side of [-1, 1]) {
    const [fx0, fx1] = pair(side, 0.082, 0.122);
    box(sw, [fx0, py - 0.22, pz - 0.07], [fx1, py + 0.04, pz + 0.07], 'gunmetal', tag);
    if (detailed) {
      sw.disc({ at: [side * 0.124, py, pz], normal: [side, 0, 0], r: 0.028, seg: 6, material: 'steel', tag });
    }
  }
  sw.tube({ points: [[px - 0.13, py, pz], [px + 0.13, py, pz]], r: 0.022, seg: 6, material: 'steel', tag });
  sw.tube({ points: [[px - 0.10, py - 0.16, pz], [px - 0.28, py - 0.16, pz]], r: 0.018, seg: 5, material: 'dark', tag });

  // --- 2. Hyper-Detailed .50 Cal Heavy Machine Gun & Curved Shield (`boat-bow-hmg`) ---
  const g = hmg.rounds;
  g.box({ min: [px - 0.082, py - 0.095, pz - 0.42], max: [px + 0.082, py + 0.095, pz + 0.22], bevel: 0.02, axis: 'z', material: 'dark', tag });
  box(g, [px - 0.086, py + 0.092, pz - 0.24], [px + 0.086, py + 0.145, pz + 0.20], 'gunmetal', tag);
  // Top feed-cover latch & starboard retracting charging handle.
  box(g, [px - 0.045, py + 0.144, pz + 0.12], [px + 0.045, py + 0.164, pz + 0.18], 'steel', tag);
  g.tube({ points: [[px + 0.08, py + 0.01, pz - 0.04], [px + 0.155, py + 0.01, pz - 0.04], [px + 0.155, py + 0.01, pz + 0.06]], r: 0.012, seg: 4, material: 'steel', tag });
  // Front iron post sight aligned with 1P ring sightline (y = py + 0.175).
  box(g, [px - 0.010, py + 0.142, pz - 0.36], [px + 0.010, py + 0.192, pz - 0.33], 'dark', tag);

  // Multi-station lathed .50 cal barrel with perforated support jacket, cooling ribs & flared flash hider!
  // Starts at pz - 0.38 and ends EXACTLY at pz - bow.muzzle (-3.75 m!).
  const tipL = bow.muzzle - 0.38;
  barrel(g, [px, py, pz - 0.38], [
    [0.0, 0.068, 'gunmetal'], [0.16, 0.068, 'gunmetal'], [0.17, 0.056, 'dark'], [0.22, 0.056, 'dark'],
    [0.23, 0.040, 'gunmetal'], [tipL - 0.16, 0.036, 'gunmetal'],
    [tipL - 0.15, 0.048, 'dark'], [tipL - 0.04, 0.052, 'dark'], [tipL, 0.060, 'dark'],
  ], { tag, seg: 10, bore: 0.56 });
  if (detailed) {
    for (const dz of [0.05, 0.10, 0.15]) {
      g.torus({ at: [px, py, pz - 0.38 - dz], axis: 'z', R: 0.068, r: 0.009, seg: 8, tube: 4, material: 'dark', tag });
    }
  }

  // Curved 3-panel armored gun shield (beveled steel armor, framed vision slot, interior stiffening ribs & bolts).
  g.prism({
    axis: 'z',
    polygon: [
      [px - 0.26, py - 0.24], [px + 0.34, py - 0.24], [px + 0.34, py + 0.26],
      [px + 0.28, py + 0.32], [px - 0.20, py + 0.32], [px - 0.26, py + 0.26],
    ],
    range: [pz - 0.54, pz - 0.495], bevel: 0.012, material: 'drab', tag,
  });
  for (const [side, edgeX, outerX, wingZ] of [[-1, px - 0.26, px - 0.40, pz - 0.34], [1, px + 0.34, px + 0.48, pz - 0.32]]) {
    g.prism({
      axis: 'y',
      polygon: [
        [pz - 0.54, edgeX], [wingZ - 0.04, outerX], [wingZ, outerX - side * 0.045], [pz - 0.495, edgeX - side * 0.015],
      ],
      range: [py - 0.24, py + 0.26], bevel: 0.010, material: 'drab', tag,
    });
  }
  // Armored vision slot with brushed steel bezel frame + barrel collar + interior gunner-facing brace ribs!
  box(g, [px + 0.07, py + 0.12, pz - 0.556], [px + 0.26, py + 0.22, pz - 0.482], 'gunmetal', tag);
  box(g, [px + 0.09, py + 0.14, pz - 0.562], [px + 0.24, py + 0.20, pz - 0.478], 'dark', tag);
  box(g, [px - 0.11, py - 0.11, pz - 0.555], [px + 0.11, py + 0.11, pz - 0.485], 'gunmetal', tag);
  // Horizontal reinforcement rib across inner face of gun shield (adds crisp detail in 1P gunner view!).
  box(g, [px - 0.24, py + 0.23, pz - 0.498], [px + 0.32, py + 0.26, pz - 0.475], 'gunmetal', tag);
  if (detailed) {
    for (const [bx, by] of [[-0.20, 0.22], [0.28, 0.22], [-0.20, -0.18], [0.28, -0.18]]) {
      g.disc({ at: [px + bx, py + by, pz - 0.543], normal: [0, 0, -1], r: 0.015, seg: 6, material: 'steel', tag });
    }
  }

  // Port-side .50 cal ammo box + curved linked BRASS cartridge belt feeding into the receiver!
  box(g, [px - 0.36, py - 0.24, pz - 0.18], [px - 0.12, py + 0.04, pz + 0.16], 'drab', tag);
  box(g, [px - 0.37, py + 0.02, pz - 0.19], [px - 0.11, py + 0.06, pz + 0.17], 'panel', tag);
  grabHandle(g, [px - 0.28, py + 0.06, pz], [px - 0.18, py + 0.06, pz], { standoff: [0, 0.038, 0], r: 0.009, seg: 4, bend: 0, material: 'dark', tag });
  for (let i = 0; i < 5; i++) {
    const t = i / 4;
    const bx = px - 0.23 + t * 0.16;
    const by = py + 0.06 + Math.sin(t * Math.PI) * 0.055;
    g.tube({ points: [[bx, by, pz - 0.08], [bx, by, pz + 0.02]], r: 0.012, seg: 4, material: 'brass', tag });
    if (detailed) box(g, [bx - 0.011, by - 0.013, pz - 0.05], [bx + 0.011, by + 0.013, pz - 0.01], 'dark', tag);
  }

  // Starboard-side canvas brass catcher bag hanging on a steel wire mouth frame!
  box(g, [px + 0.085, py - 0.08, pz - 0.14], [px + 0.21, py + 0.02, pz + 0.06], 'steel', tag);
  g.prism({
    axis: 'z',
    polygon: [
      [px + 0.09, py - 0.04], [px + 0.20, py - 0.04],
      [px + 0.23, py - 0.22], [px + 0.17, py - 0.28], [px + 0.09, py - 0.24],
    ],
    range: [pz - 0.13, pz + 0.05], bevel: 0.014, material: 'canvas', tag,
  });

  // Rear spade grips & butterfly trigger (matching grips.left/right at [±0.14, py-0.05, pz+0.28]).
  box(g, [px - 0.16, py - 0.06, pz + 0.21], [px + 0.16, py + 0.03, pz + 0.26], 'gunmetal', tag);
  for (const side of [-1, 1]) {
    g.tube({ points: [[px + side * 0.14, py - 0.14, pz + 0.285], [px + side * 0.14, py + 0.04, pz + 0.285]], r: 0.022, seg: 5, material: 'dark', tag });
    g.tube({ points: [[px + side * 0.14, py - 0.05, pz + 0.24], [px + side * 0.14, py - 0.05, pz + 0.285]], r: 0.014, seg: 4, material: 'steel', tag });
  }
  box(g, [px - 0.055, py - 0.02, pz + 0.25], [px + 0.055, py + 0.035, pz + 0.29], 'steel', tag);
}
