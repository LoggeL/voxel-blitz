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

/**
 * Staggered off-road tread blocks round a tyre (axle along X, centred at `at`).
 * Use an even `count` so the wheel's bounds stay centred on its axle (no wobble).
 */
export function treadBlocks(rounds, { at = [0, 0, 0], inner, outer, count = 12, half = 0.17, gap = 0.02, material = 'rubber', tag = null } = {}) {
  const pitch = TAU / count, w = outer * pitch * 0.27;
  for (const [row, x0, x1] of [[0, -half, -gap / 2], [1, gap / 2, half]]) {
    for (let i = 0; i < count; i++) {
      const a = (i + row * 0.5) * pitch, c = Math.cos(a), s = Math.sin(a);
      const p = (r, o) => [at[1] + c * r - s * o, at[2] + s * r + c * o];
      rounds.prism({ axis: 'x', polygon: [p(inner, -w), p(outer, -w * 0.8), p(outer, w * 0.8), p(inner, w)], range: [at[0] + x0, at[0] + x1], material, tag });
    }
  }
}

/**
 * Tank-grade wheel face hardware: central hub cap disc and perimeter lug bolts
 * (with one optional brass index bolt like tank-tracks.js), facing `side` (±1) along X.
 */
export function boltedHub(rounds, at, { side = 1, radius = 0.22, bolts = 6, boltRadius = 0.028, boltRing = 0.72, hubRadius = 0.34, capMaterial = 'steel', boltMaterial = 'dark', accentBolt = true, tag = null } = {}) {
  const normal = [side, 0, 0];
  rounds.disc({ at: [at[0] + side * 0.002, at[1], at[2]], normal, r: radius * hubRadius, seg: 8, material: capMaterial, tag });
  const ring = radius * boltRing;
  for (let i = 0; i < bolts; i++) {
    const a = i * TAU / bolts;
    rounds.disc({ at: [at[0], at[1] + ring * Math.cos(a), at[2] + ring * Math.sin(a)], normal, r: boltRadius, seg: 5,
      material: accentBolt && i === 0 ? 'brass' : boltMaterial, tag });
  }
}

/**
 * Tank-style canted smoke grenade discharger bank (`count` stepped tubes with dark mouths),
 * mounted on `side` (±1) facing forward (-Z).
 */
export function smokeDischarger(rounds, at, { side = 1, count = 3, r = 0.068, length = 0.38, cantX = 0.05, cantY = 0.07, stepY = 0.17, stepZ = 0.09, seg = 10, material = 'gunmetal', boreMaterial = 'exhaust', tag = null } = {}) {
  for (let i = 0; i < count; i++) {
    const a = [at[0], at[1] + i * stepY, at[2]];
    const b = [at[0] + side * cantX, at[1] + i * stepY + cantY, at[2] - length + (i % 2) * stepZ];
    rounds.tube({ points: [a, b], r, seg, material, tag });
    const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], len = Math.hypot(d[0], d[1], d[2]) || 1;
    const n = [d[0] / len, d[1] / len, d[2] / len];
    rounds.disc({ at: [b[0] + n[0] * 0.003, b[1] + n[1] * 0.003, b[2] + n[2] * 0.003], normal: n, r: r * 0.74, seg, material: boreMaterial, tag });
  }
}

/** Heavy bumper tow bracket + U-shaped shackle loop extending along `dir` (-1 front, +1 rear) of Z. */
export function towShackle(rounds, at, { dir = -1, width = 0.16, drop = 0.11, reach = 0.13, r = 0.03, material = 'hazard', bracketMaterial = 'dark', seg = 5, tag = null } = {}) {
  const hw = width * 0.5, z0 = Math.min(at[2], at[2] - dir * 0.14), z1 = Math.max(at[2], at[2] - dir * 0.14);
  rounds.box({ min: [at[0] - hw - 0.03, at[1] - drop - 0.04, z0], max: [at[0] + hw + 0.03, at[1] + 0.06, z1], bevel: 0.015, axis: 'z', material: bracketMaterial, tag });
  rounds.tube({
    points: [
      [at[0] - hw, at[1], at[2]], [at[0] - hw, at[1] - drop, at[2] + dir * reach],
      [at[0] + hw, at[1] - drop, at[2] + dir * reach], [at[0] + hw, at[1], at[2]],
    ],
    r, seg, bend: 0, material, tag,
  });
}

/** Bent exhaust pipe/stack with dark bore disc at the tip and optional heat-shield collar. */
export function exhaustPipe(rounds, points, { r = 0.05, seg = 8, bend = 0.08, material = 'gunmetal', tipMaterial = 'exhaust', shield = false, shieldMaterial = 'dark', tag = null } = {}) {
  if (!points || points.length < 2) return;
  rounds.tube({ points, r, seg, bend, material, tag });
  const prev = points[points.length - 2], tip = points[points.length - 1];
  const d = [tip[0] - prev[0], tip[1] - prev[1], tip[2] - prev[2]], len = Math.hypot(d[0], d[1], d[2]) || 1;
  const n = [d[0] / len, d[1] / len, d[2] / len];
  rounds.disc({ at: [tip[0] + n[0] * 0.003, tip[1] + n[1] * 0.003, tip[2] + n[2] * 0.003], normal: n, r: r * 0.72, seg, material: tipMaterial, tag });
  if (shield && len > 0.3) {
    const a = [prev[0] + n[0] * len * 0.2, prev[1] + n[1] * len * 0.2, prev[2] + n[2] * len * 0.2];
    const b = [prev[0] + n[0] * len * 0.78, prev[1] + n[1] * len * 0.78, prev[2] + n[2] * len * 0.78];
    rounds.tube({ points: [a, b], r: r * 1.45, seg: Math.max(8, seg), material: shieldMaterial, tag });
  }
}

/** Slotted muzzle brake or flared conical flash hider extending along -Z from `at` (rear of brake). */
export function muzzleBrake(rounds, at, { radius = 0.065, length = 0.26, baffles = 2, style = 'slotted', material = 'dark', boreMaterial = 'exhaust', seg = 10, tag = null } = {}) {
  if (style === 'flared') {
    rounds.lathe({
      at, axis: 'z', dir: -1, seg, tag, material,
      profile: [
        [0, 0, 0.8], [0, radius * 0.85, 0.9], [length * 0.35, radius * 0.9, 1], [length, radius * 1.38, 1],
        [length, radius * 0.95, 1, boreMaterial], [length * 0.3, radius * 0.55, 0.5, boreMaterial], [length * 0.3, 0, 0.5, boreMaterial],
      ],
    });
    return;
  }
  rounds.lathe({
    at, axis: 'z', dir: -1, seg, tag, material,
    profile: [
      [0, 0, 0.8], [0, radius, 1], [length, radius, 1], [length, radius * 0.65, 1, boreMaterial],
      [length * 0.5, radius * 0.6, 0.5, boreMaterial], [length * 0.5, 0, 0.5, boreMaterial],
    ],
  });
  const count = Math.max(1, baffles), slot = length / count;
  for (let i = 0; i < count; i++) {
    const z1 = at[2] - i * slot - slot * 0.15, z0 = z1 - slot * 0.55;
    rounds.box({ min: [at[0] - radius * 1.65, at[1] - radius * 1.15, z0], max: [at[0] + radius * 1.65, at[1] + radius * 1.15, z1], bevel: radius * 0.22, axis: 'z', material, tag });
  }
}

/** Multi-barrel rotary cluster (M134 minigun / Vulcan) along -Z from `at` (breech face). */
export function rotaryBarrelBundle(rounds, at, { length = 0.82, bundleRadius = 0.055, barrelRadius = 0.016, barrels = 6, clamps = 2, seg = 6, material = 'gunmetal', clampMaterial = 'dark', tag = null } = {}) {
  rounds.tube({ points: [at, [at[0], at[1], at[2] - length * 0.92]], r: bundleRadius * 0.42, seg: 6, material: clampMaterial, tag });
  for (let i = 0; i < barrels; i++) {
    const a = i * TAU / barrels, bx = at[0] + Math.cos(a) * bundleRadius, by = at[1] + Math.sin(a) * bundleRadius;
    rounds.tube({ points: [[bx, by, at[2]], [bx, by, at[2] - length]], r: barrelRadius, seg, material, tag });
  }
  for (let c = 1; c <= clamps; c++) {
    const z = at[2] - length * (c / (clamps + 0.22)), r = bundleRadius + barrelRadius * 1.35;
    rounds.lathe({
      at: [at[0], at[1], z], axis: 'z', dir: -1, seg: 12, tag, material: clampMaterial,
      profile: [[0, 0], [0, r], [0.055, r], [0.055, 0]],
    });
  }
}

/** Jet turkey-feather exhaust nozzle along `dir` (+1 aft) of Z with converging petals and recessed throat. */
export function nozzlePetals(rounds, at, { outerRadius = 0.36, innerRadius = 0.24, length = 0.56, petals = 10, dir = 1, seg = 14, material = 'gunmetal', petalMaterial = 'dark', innerMaterial = 'exhaust', tag = null } = {}) {
  rounds.lathe({
    at, axis: 'z', dir, seg, tag, material,
    profile: [
      [0, 0, 0.6, innerMaterial], [0, outerRadius, 0.9, material], [length * 0.45, outerRadius * 1.02, 1, material],
      [length * 0.55, outerRadius * 0.98, 1, petalMaterial], [length, outerRadius * 0.84, 1, petalMaterial],
      [length, innerRadius, 0.9, innerMaterial], [length * 0.2, innerRadius * 0.78, 0.5, innerMaterial], [length * 0.2, 0, 0.5, innerMaterial],
    ],
  });
  for (let i = 0; i < petals; i++) {
    const a = i * TAU / petals, c = Math.cos(a), s = Math.sin(a);
    const r0 = outerRadius * 1.01, r1 = outerRadius * 0.85;
    rounds.tube({
      points: [
        [at[0] + c * r0, at[1] + s * r0, at[2] + dir * length * 0.46],
        [at[0] + c * r1, at[1] + s * r1, at[2] + dir * length * 0.98],
      ],
      r: outerRadius * 0.06, seg: 4, material: petalMaterial, tag,
    });
  }
}

/** Electro-optical / FLIR gimbal sensor turret ball with hooded recessed lens. */
export function sensorTurret(rounds, at, { radius = 0.22, lensRadius = 0.085, dir = -1, material = 'gunmetal', bezelMaterial = 'dark', lensMaterial = 'screen', seg = 12, rings = 7, tag = null } = {}) {
  rounds.sphere({ at, r: radius, axis: 'y', seg, rings, material, tag });
  const front = [at[0], at[1], at[2] + dir * radius * 0.72];
  rounds.lathe({
    at: front, axis: 'z', dir, seg: Math.max(8, seg), tag, material: bezelMaterial,
    profile: [
      [0, 0, 0.8], [0, lensRadius * 1.25, 0.9], [radius * 0.36, lensRadius * 1.22, 1],
      [radius * 0.36, lensRadius * 0.95, 1, lensMaterial], [radius * 0.26, lensRadius * 0.88, 0.85, lensMaterial], [radius * 0.26, 0, 0.85, lensMaterial],
    ],
  });
}

/** Sleek cylindrical missile with ogive warhead, warning band, tail nozzle and cruciform fins along `dir` of Z from tail `at`. */
export function missileBody(rounds, at, { length = 1.5, radius = 0.085, finSpan = 0.25, finChord = 0.24, canards = true, dir = -1, bodyMaterial = 'missile', warheadMaterial = 'warhead', bandMaterial = 'marking', finMaterial = 'dark', seg = 10, tag = null } = {}) {
  rounds.lathe({
    at, axis: 'z', dir, seg, tag, material: bodyMaterial,
    profile: [
      [0, 0, 0.6, 'exhaust'], [0, radius * 0.65, 0.8, 'dark'], [0.06, radius * 0.82, 0.9, 'dark'],
      [0.08, radius, 1, bodyMaterial], [length * 0.68, radius, 1, bandMaterial], [length * 0.76, radius, 1, warheadMaterial],
      [length * 0.86, radius * 0.82, 1, warheadMaterial], [length * 0.95, radius * 0.42, 1, warheadMaterial], [length, 0, 1, warheadMaterial],
    ],
  });
  const finT = radius * 0.24, z0 = Math.min(at[2] + dir * 0.08, at[2] + dir * (0.08 + finChord)), z1 = Math.max(at[2] + dir * 0.08, at[2] + dir * (0.08 + finChord));
  rounds.box({ min: [at[0] - finSpan, at[1] - finT, z0], max: [at[0] + finSpan, at[1] + finT, z1], bevel: 0.006, axis: 'z', material: finMaterial, tag });
  rounds.box({ min: [at[0] - finT, at[1] - finSpan, z0], max: [at[0] + finT, at[1] + finSpan, z1], bevel: 0.006, axis: 'z', material: finMaterial, tag });
  if (canards) {
    const cz0 = Math.min(at[2] + dir * length * 0.64, at[2] + dir * length * 0.74), cz1 = Math.max(at[2] + dir * length * 0.64, at[2] + dir * length * 0.74);
    const cSpan = finSpan * 0.68;
    rounds.box({ min: [at[0] - cSpan, at[1] - finT * 0.8, cz0], max: [at[0] + cSpan, at[1] + finT * 0.8, cz1], bevel: 0.004, axis: 'z', material: finMaterial, tag });
  }
}

/** Beveled military jerrycan with top carry handle and filler cap (bottom centred at `at`). */
export function jerrycan(rounds, at, { width = 0.36, height = 0.48, depth = 0.18, material = 'canvas', handleMaterial = 'dark', capMaterial = 'gunmetal', tag = null } = {}) {
  const hw = width * 0.5, hd = depth * 0.5;
  rounds.box({ min: [at[0] - hw, at[1], at[2] - hd], max: [at[0] + hw, at[1] + height, at[2] + hd], bevel: 0.03, axis: 'z', material, tag });
  rounds.tube({
    points: [
      [at[0] - hw * 0.55, at[1] + height, at[2]], [at[0] - hw * 0.55, at[1] + height + 0.06, at[2]],
      [at[0] + hw * 0.35, at[1] + height + 0.06, at[2]], [at[0] + hw * 0.35, at[1] + height, at[2]],
    ],
    r: 0.014, seg: 5, bend: 0.025, material: handleMaterial, tag,
  });
  rounds.lathe({ at: [at[0] + hw * 0.65, at[1] + height, at[2]], axis: 'y', seg: 8, tag, material: capMaterial,
    profile: [[0, 0], [0, 0.035], [0.045, 0.035], [0.045, 0]] });
}

/** Bent U-shaped crew grab handle or tie-down loop from `a` to `b`, standing off by `standoff`. */
export function grabHandle(rounds, a, b, { standoff = [0, 0.06, 0], r = 0.016, seg = 5, bend = 0.028, material = 'steel', tag = null } = {}) {
  rounds.tube({
    points: [
      a, [a[0] + standoff[0], a[1] + standoff[1], a[2] + standoff[2]],
      [b[0] + standoff[0], b[1] + standoff[1], b[2] + standoff[2]], b,
    ],
    r, seg, bend, material, tag,
  });
}

/** Multi-blade marine ('z') or quadrotor ('y') propeller centred at `at`. */
export function propeller(rounds, at, { radius = 0.2, hubRadius = 0.048, hubLength = 0.11, blades = 3, axis = 'z', bladeChord = 0.06, material = 'brass', hubMaterial = 'gunmetal', seg = 10, tag = null } = {}) {
  const half = hubLength * 0.5;
  rounds.lathe({
    at: [at[0] - (axis === 'x' ? half : 0), at[1] - (axis === 'y' ? half : 0), at[2] - (axis === 'z' ? half : 0)],
    axis, seg, tag, material: hubMaterial,
    profile: [[0, 0], [0, hubRadius], [hubLength * 0.72, hubRadius * 0.9], [hubLength, 0]],
  });
  const thick = Math.max(0.008, bladeChord * 0.18), hc = bladeChord * 0.5;
  for (let i = 0; i < blades; i++) {
    const a = i * TAU / blades, c = Math.cos(a), s = Math.sin(a);
    const p2 = (r, o) => [c * r - s * o, s * r + c * o];
    const r0 = hubRadius * 0.7, r1 = radius;
    const poly = [p2(r0, -hc * 0.5), p2(r1 * 0.75, -hc), p2(r1, -hc * 0.6), p2(r1, hc * 0.6), p2(r1 * 0.75, hc), p2(r0, hc * 0.5)];
    if (axis === 'z') {
      rounds.prism({ axis: 'z', polygon: poly.map(([x, y]) => [at[0] + x, at[1] + y]), range: [at[2] - thick, at[2] + thick], bevel: thick * 0.35, material, tag });
    } else if (axis === 'y') {
      rounds.prism({ axis: 'y', polygon: poly.map(([z, x]) => [at[2] + z, at[0] + x]), range: [at[1] - thick, at[1] + thick], bevel: thick * 0.35, material, tag });
    } else {
      rounds.prism({ axis: 'x', polygon: poly.map(([y, z]) => [at[1] + y, at[2] + z]), range: [at[0] - thick, at[0] + thick], bevel: thick * 0.35, material, tag });
    }
  }
}
