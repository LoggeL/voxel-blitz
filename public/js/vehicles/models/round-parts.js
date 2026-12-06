// Round hardware shared by the voxel vehicle models (less-blocky vehicles, plan D9): parametric
// wheels, lamps, whips, barrels, sprockets, rotor blades and rocket pods. Everything is generated at
// build time from a few numbers into a part's RoundSet (`part.rounds`, round.js), so it merges with
// that part's voxels (same pivot, tags and draw call). Call these only when the type's geometry
// profile has `round` on; the voxel branch of the model stays today's look.
// Ported from the VMIX study (vmix-parts.js); the dish wheel follows the VMESH wheel.

const TAU = Math.PI * 2;

/**
 * Lathe profile of a road wheel along its axle (t across the width, r radial), symmetric about
 * t = 0: domed hub, dished rim with a lip, bulged sidewall and a flat tread. Materials per segment.
 * `groove` > 0 cuts a groove round the middle of the tread (twin tyres).
 */
export function wheelProfile({ radius, width, rim = 0.62, hub = 0.18, tyre = 'rubber', dish = 'drab', cap = 'dark', groove = 0 }) {
  const h = width / 2, rr = radius * rim, hr = radius * hub;
  const side = [
    [-h + 0.02, 0, 1, cap], [-h + 0.02, hr * 0.7, 1, cap], [-h + 0.04, hr, 0.9, dish],
    [-h + 0.08, rr * 0.82, 0.8, dish], [-h + 0.04, rr, 0.85, dish], [-h + 0.01, rr + 0.02, 0.75, tyre],
    [-h, rr + (radius - rr) * 0.45, 1, tyre], [-h + 0.02, radius - 0.03, 1, tyre], [-h + 0.05, radius, 1, tyre],
  ];
  return mirrorProfile(side, groove ? [[-groove / 2, radius, 1, tyre], [-groove / 4, radius - 0.06, 0.7, tyre], [groove / 4, radius - 0.06, 0.7, tyre], [groove / 2, radius, 1, tyre]] : []);
}

/**
 * Dish wheel (VMESH proportions, scaled to `radius` and `width`): a tyre with rounded shoulders and
 * a bead, a shallow pressed dish in the team drab and a dark hub boss. One closed lathe profile.
 */
export function dishWheelProfile({ radius, width, tyre = 'rubber', dish = 'drab', cap = 'dark' }) {
  // VMESH jeep wheel: radius 0.448, half width 0.2.
  const R = radius / 0.448, H = width / 2 / 0.2;
  const side = [
    [-0.19 * H, 0, 1, cap], [-0.19 * H, 0.08 * R, 1, cap], [-0.16 * H, 0.1 * R, 0.85, dish],
    [-0.15 * H, 0.2 * R, 0.8, dish], [-0.16 * H, 0.27 * R, 0.85, dish], [-0.2 * H, 0.29 * R, 0.75, tyre],
    [-0.196 * H, 0.36 * R, 1, tyre], [-0.18 * H, 0.425 * R, 1, tyre], [-0.14 * H, 0.448 * R, 1, tyre],
  ];
  return mirrorProfile(side);
}

/** A symmetric lathe profile from its near half (t < 0); `middle` points go between the halves. */
function mirrorProfile(side, middle = []) {
  // A mirrored point colours the segment that starts at it (toward the hub), so it takes the
  // material of the segment one step further in on the near side.
  const mirrored = side.map(([t, r, ao], i) => [-t, r, ao, side[Math.max(0, i - 1)][3]]).reverse();
  return [...side, ...middle, ...mirrored];
}

/** Tank road wheel (true metres): rubber tyre with rounded shoulders, a dished drab disc and a dark hub. */
export function roadWheel(rounds, at, { radius = 0.33, width = 0.4, axis = 'x', seg = 10, tag = null, tyre = 'rubber', dish = 'drab', cap = 'dark' } = {}) {
  const k = radius / 0.33, h = width / 0.4;
  const side = [[-0.18 * h, 0, 1, cap], [-0.18 * h, 0.06 * k, 1, cap], [-0.16 * h, 0.08 * k, 0.9, dish], [-0.13 * h, 0.2 * k, 0.8, dish],
    [-0.17 * h, 0.23 * k, 0.85, tyre], [-0.2 * h, 0.29 * k, 1, tyre], [-0.17 * h, 0.33 * k, 1, tyre]];
  rounds.lathe({ at, axis, seg, tag, material: tyre, profile: mirrorProfile(side) });
}

/**
 * Drive sprocket or idler (axle along `axis`): a lathed disc with a domed hub; `teeth` > 0 adds
 * that many flat-shaded teeth round the rim (axis 'x' only, the tank's track axle).
 */
export function sprocket(rounds, at, { radius = 0.31, width = 0.4, axis = 'x', teeth = 0, seg = 14, tag = null, material = 'gunmetal', hub = 'dark' } = {}) {
  const k = radius / 0.31, h = width / 0.4;
  rounds.lathe({ at, axis, seg, tag, material, profile: [
    [-0.2 * h, 0, 1, hub], [-0.2 * h, 0.1 * k, 1, hub], [-0.17 * h, 0.12 * k, 0.9], [-0.14 * h, 0.24 * k, 0.8], [-0.18 * h, 0.3 * k, 1], [-0.18 * h, radius, 1],
    [0.18 * h, radius, 1], [0.18 * h, 0.3 * k, 1], [0.14 * h, 0.24 * k, 0.8], [0.17 * h, 0.12 * k, 0.9, hub], [0.2 * h, 0.1 * k, 1, hub], [0.2 * h, 0, 1, hub]] });
  if (!teeth || axis !== 'x') return;
  // round.js prisms along x take the polygon in (y, z).
  const w = 0.045 * k, inner = radius - 0.03 * k, outer = radius + 0.06 * k;
  for (let i = 0; i < teeth; i++) {
    const a = i / teeth * TAU, c = Math.cos(a), s = Math.sin(a);
    const p = (r, o) => [at[1] + c * r - s * o, at[2] + s * r + c * o];
    rounds.prism({ axis: 'x', polygon: [p(inner, -w), p(outer, -w * 0.5), p(outer, w * 0.5), p(inner, w)], range: [at[0] - 0.06 * h, at[0] + 0.06 * h], material, tag });
  }
}

/** A round lamp (bezel ring and domed lens) facing along `dir` (-1/+1) of `axis`, mounted at `at`. */
export function lamp(rounds, at, { axis = 'z', dir = -1, r = 0.1, lens = 'head', bezel = 'dark', tag = null, seg = 12 } = {}) {
  rounds.lathe({ at, axis, dir, seg, tag, material: bezel, profile: [
    [0, 0, 1, bezel], [0, r, 1, bezel], [0.05, r, 1, bezel], [0.06, r * 0.86, 1, lens], [0.075, r * 0.5, 1, lens], [0.08, 0, 1, lens],
  ] });
}

/** A whip antenna: a lathe base and a thin tapered rod from `base` up `height` metres. */
export function whip(rounds, base, height, { tag = null, lean = [0, 0], r = [0.02, 0.007], seg = 5 } = {}) {
  rounds.lathe({ at: base, axis: 'y', seg: 8, tag, material: 'gunmetal', profile: [[0, 0], [0, 0.06], [0.05, 0.06], [0.09, 0.03], [0.12, 0.03], [0.12, 0]] });
  rounds.tube({ points: [[base[0], base[1] + 0.1, base[2]], [base[0] + lean[0], base[1] + height, base[2] + lean[1]]], r, seg, material: 'dark', tag });
}

/**
 * A gun barrel along -Z from `at` (the breech end): `stations` = [[length, radius, material?], ...].
 * Ends in a dark bore (`bore` = bore radius as a fraction of the tip radius).
 */
export function barrel(rounds, at, stations, { tag = null, seg = 12, bore = 0.5 } = {}) {
  const profile = [[0, 0, 0.8, stations[0][2] || 'gunmetal']];
  for (const [t, r, material] of stations) profile.push([t, r, 1, material || 'gunmetal']);
  const [tipT, tipR] = stations.at(-1);
  profile.push([tipT, tipR * bore, 1, 'exhaust'], [tipT - 0.06, tipR * bore * 0.8, 0.5, 'exhaust'], [tipT - 0.06, 0, 0.5, 'exhaust']);
  rounds.lathe({ at, axis: 'z', dir: -1, seg, tag, material: 'gunmetal', profile });
}

/** Airfoil section (chord along u, thickness along v), 0.36 m chord and 6 cm thick at scale 1. */
const FOIL = Object.freeze([[-0.18, 0], [-0.15, 0.024], [-0.06, 0.032], [0.08, 0.02], [0.18, 0.004], [0.18, -0.004], [0.08, -0.012], [-0.06, -0.022], [-0.15, -0.018]]);

/**
 * One rotor blade: a flat-shaded airfoil prism from `root` to `tip` metres out from the hub along
 * `axis` ('x' or 'z') on side `sign` (±1), chord centred on `chord` (the other horizontal axis),
 * at height `y`. The outer `tipLength` metres take `tipMaterial` (painted tips).
 */
export function rotorBlade(rounds, hub, { axis = 'x', sign = 1, chord, y = hub[1], root = 0.42, tip, tipLength = 0.4, scale = 1, material = 'rotor', tipMaterial = 'tip', bevel = 0.01, tag = null } = {}) {
  const along = axis === 'x' ? hub[0] : hub[2];
  const centre = chord ?? (axis === 'x' ? hub[2] : hub[0]);
  // round.js prisms take the polygon in (y, z) for x and (x, y) for z.
  const polygon = FOIL.map(([c, th]) => axis === 'x' ? [y + th * scale, centre + c * scale * sign] : [centre - c * scale * sign, y + th * scale]);
  const span = (a, b, mat) => rounds.prism({ axis, polygon, range: sign > 0 ? [along + a, along + b] : [along - b, along - a], bevel, bevelEnds: [sign < 0, sign > 0], material: mat, tag });
  if (tipLength > 0 && tip - tipLength > root) { span(root, tip - tipLength, material); span(tip - tipLength, tip, tipMaterial); }
  else span(root, tip, material);
}

/**
 * Rocket pod along -Z with its face at `face` (the def's pod side point): a lathed body with a
 * rounded rear and a lip round the face, and `rockets` rocket noses (one centre plus a ring) in it.
 */
export function pod(rounds, face, { length = 1.1, radius = 0.3, rockets = 7, ring = 0.14, seg = 16, tag = null, material = 'panel', warhead = 'warhead' } = {}) {
  const k = radius / 0.3, L = length;
  rounds.lathe({ at: [face[0], face[1], face[2] + L], axis: 'z', dir: -1, seg, tag, material, profile: [
    [0, 0, 0.8], [0, 0.2 * k, 0.8], [0.1, radius, 1], [L - 0.06, radius, 1], [L, 0.28 * k, 1, 'gunmetal'], [L, 0.25 * k, 1, 'dark'], [L - 0.06, 0.24 * k, 0.5, 'dark'], [L - 0.06, 0, 0.5]] });
  const around = Math.max(0, rockets - 1);
  for (let i = 0; i < rockets; i++) {
    const centre = i === around;
    const a = around ? i / around * TAU : 0, rr = centre ? 0 : ring * k;
    rounds.lathe({ at: [face[0] + Math.cos(a) * rr, face[1] + Math.sin(a) * rr, face[2] + 0.06], axis: 'z', dir: -1, seg: 6, tag, material: warhead,
      profile: [[0, 0.05 * k], [0.04, 0.05 * k], [0.08, 0.02 * k], [0.09, 0]] });
  }
}
