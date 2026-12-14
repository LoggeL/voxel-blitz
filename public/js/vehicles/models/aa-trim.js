// Close-up Panzer-grade trim authored directly into the Mobile AA's existing
// hull and turret meshes (zero extra draw calls). Every piece carries its
// parent's break-away fragment tag so wrecks and fragments stay clean.
import { whip } from './round-parts.js';

const TAU = Math.PI * 2;

function box(set, min, max, material, tag = null) {
  set.box({ min, max, material, bevel: 0, tag });
}

function panel(set, axis, polygon, range, material, tag = null, bevel = 0) {
  set.prism({ axis, polygon, range, material, tag, bevel });
}

function pair(side, lo, hi) {
  return side < 0 ? [-hi, -lo] : [lo, hi];
}

/** Hull close-up armor, glacis hardware, driver optics, skirt details, engine deck and stowage. */
export function dressAaHull(hull, detailed) {
  const set = hull.rounds;

  // AA voxel hull deck snaps 1.5 -> 1.6 m (driver hatch & stowage bins span 1.6..1.8 m).
  // Sloped front nose fascia, recessed intake plenum and horizontal armor louvers.
  panel(set, 'x', [[0.59, -2.63], [0.68, -2.805], [1.01, -2.805], [1.16, -2.68], [1.16, -2.31], [0.59, -2.31]],
    [-1.04, 1.04], 'drab');
  box(set, [-0.57, 0.74, -2.825], [0.57, 1.02, -2.752], 'rubber');
  for (const y of [0.79, 0.89, 0.99]) box(set, [-0.56, y, -2.845], [0.56, y + 0.03, -2.818], 'gunmetal');

  // Glacis splash-guard brow and spare track links bolted cleanly on the upper glacis slope.
  panel(set, 'x', [[1.44, -2.42], [1.51, -2.42], [1.56, -2.28], [1.49, -2.28]], [-1.14, 1.14], 'drab');
  for (const x of [0.34, 0.78]) {
    box(set, [x - 0.16, 1.41, -2.60], [x + 0.16, 1.46, -2.42], 'track');
  }

  // Front braided steel tow cable draped cleanly between the two tow clevises.
  set.tube({ points: [[-0.68, 0.65, -2.78], [0, 0.53, -2.87], [0.68, 0.65, -2.78]],
    r: 0.022, seg: 4, material: 'steel', caps: false });

  // Driver armored periscope hood (on top of the y = 1.6..1.8 voxel hatch): visor brow & 3 vision blocks.
  box(set, [-1.19, 1.77, -2.01], [-0.41, 1.825, -1.75], 'drab');
  box(set, [-1.14, 1.66, -2.012], [-0.46, 1.77, -1.86], 'gunmetal');
  for (const x of [-1.04, -0.80, -0.56]) {
    box(set, [x - 0.06, 1.69, -2.022], [x + 0.06, 1.74, -2.008], 'steel');
  }

  // Engine radiator deck (y = 1.60 deck top): armored louver frame, slatted grille bars and twin cooling fan rings.
  box(set, [-0.92, 1.585, 1.32], [0.92, 1.635, 2.58], 'gunmetal');
  box(set, [-0.84, 1.60, 1.38], [0.84, 1.628, 2.52], 'exhaust');
  for (const z of [1.50, 1.92, 2.34]) {
    box(set, [-0.84, 1.625, z], [0.84, 1.652, z + 0.06], 'gunmetal');
  }
  if (detailed) {
    for (const x of [-0.42, 0.42]) {
      set.disc({ at: [x, 1.656, 1.96], normal: [0, 1, 0], r: 0.24, inner: 0.17, seg: 8, material: 'drab' });
      set.disc({ at: [x, 1.656, 1.96], normal: [0, 1, 0], r: 0.06, seg: 6, material: 'steel' });
    }
  }

  // Asymmetric pioneer shovel/tool kit clipped along the left engine deck edge.
  set.tube({ points: [[-1.10, 1.635, 1.48], [-1.10, 1.635, 2.34]], r: 0.022, seg: 4, material: 'seat', tag: 'tools-left' });
  box(set, [-1.15, 1.615, 1.40], [-1.05, 1.665, 1.54], 'gunmetal', 'tools-left');

  for (const side of [-1, 1]) {
    const skirtTag = side < 0 ? 'skirt-left' : null;
    const toolsTag = side < 0 ? 'tools-left' : 'tools-right';

    // Front tow clevis + hazard U-shackle, rear tow pintle hook.
    const tx = side * 0.71;
    box(set, [tx - 0.11, 0.46, -2.795], [tx + 0.11, 0.825, -2.54], 'dark');
    set.tube({ points: [[tx - 0.075, 0.67, -2.775], [tx - 0.075, 0.55, -2.905],
      [tx + 0.075, 0.55, -2.905], [tx + 0.075, 0.67, -2.775]], r: 0.035, seg: 4, material: 'hazard', caps: false });
    box(set, [tx - 0.10, 0.58, 2.74], [tx + 0.10, 0.82, 2.94], 'dark');

    // Headlamp protective brow, brush-guard bar and corner amber marker.
    const [hx0, hx1] = pair(side, 1.145, 1.585);
    box(set, [hx0, 1.39, -2.845], [hx1, 1.445, -2.55], 'drab');
    box(set, [side * 1.30 - 0.13, 1.205, -2.855], [side * 1.30 + 0.13, 1.235, -2.82], 'gunmetal');
    if (detailed) {
      const [ma, mb] = pair(side, 1.44, 1.565);
      box(set, [ma, 1.29, -2.812], [mb, 1.345, -2.745], 'hazard');
    }

    // Wheel-well shadow backing (prevents daylight leaks).
    const [wlo, whi] = pair(side, 0.95, 1.13);
    box(set, [wlo, 0.32, -2.41], [whi, 0.82, 2.41], 'dark');

    // Armored side skirt edge rail, front rubber mudguard flap, aligned panel seams, team stripe ticks and rivets.
    const [inner, outer] = pair(side, 1.575, 1.81);
    box(set, [inner, 0.745, -2.30], [outer, 0.825, 2.36], 'gunmetal', skirtTag);
    panel(set, 'x', [[0.52, -2.58], [0.56, -2.65], [0.78, -2.57], [0.76, -2.46]],
      pair(side, 1.02, 1.62), 'rubber', skirtTag);
    // Align each diagonal seam cleanly with the bottom dark joint voxels at z = [-1.2..-1.0, 0.0..0.2, 1.2..1.4].
    for (const z of [-1.06, 0.14, 1.34]) {
      panel(set, 'x', [[0.78, z], [0.78, z + 0.048], [1.345, z - 0.08], [1.345, z - 0.128]],
        pair(side, 1.735, 1.818), 'dark', skirtTag);
    }
    for (const z of [-1.52, -1.24]) {
      panel(set, 'x', [[0.86, z], [0.86, z + 0.095], [1.28, z - 0.06], [1.28, z - 0.155]],
        pair(side, 1.77, 1.82), 'stripe', skirtTag);
    }
    if (detailed) {
      for (const z of [-2.10, -1.65, -0.50, 0.65, 1.65, 2.12]) {
        set.disc({ at: [side * 1.812, 1.31, z], normal: [side, 0, 0], r: 0.032, seg: 6, material: 'steel', tag: skirtTag });
      }
    }

    // Rear exhaust muffler louvers, armored heat-shield lip and crew grab handles.
    const [ea, eb] = pair(side, 1.005, 1.395);
    for (const y of [1.06, 1.185, 1.31]) box(set, [ea, y, 2.948], [eb, y + 0.042, 3.025], 'gunmetal');
    box(set, [ea - 0.02, 1.385, 2.82], [eb + 0.02, 1.435, 3.028], 'steel');
    const [ha, hb] = pair(side, 0.50, 0.875);
    set.tube({ points: [[ha, 1.22, 2.756], [ha, 1.22, 2.92], [hb, 1.22, 2.92], [hb, 1.22, 2.756]],
      r: 0.036, seg: 4, material: 'steel', caps: false });

    // Sponson stowage bins (y = 1.60..1.80): strapped webbing and steel buckles.
    const [sa, sb] = pair(side, 1.17, 1.615);
    for (const z of [1.62, 2.18]) {
      box(set, [sa, 1.59, z], [sb, 1.82, z + 0.068], 'seat', toolsTag);
      if (detailed) box(set, [side < 0 ? -1.625 : 1.59, 1.67, z + 0.01], [side < 0 ? -1.59 : 1.625, 1.73, z + 0.055], 'steel', toolsTag);
    }
  }
}

/** SPAAG turret trim: front armor cheeks, trunnion drums, tracking radar, EO turret, cupolas, bustle, smoke & whips. */
export function dressAaTurret(turret, mainPivot, detailed) {
  const set = turret.rounds, tag = 'turret';
  const [, py, pz] = mainPivot;

  for (const side of [-1, 1]) {
    // Faceted front armor cheeks flanking the tracking radar alcove.
    const cheek = [[-1.61, 0.44], [-1.20, 1.02], [-1.04, 1.02], [-1.04, 0.44]].map(([z, x]) => [z, x * side]);
    panel(set, 'y', cheek, [1.56, 2.42], 'paint', tag);
    const upperCheek = [[-1.44, 0.46], [-1.14, 0.96], [-1.04, 0.96], [-1.04, 0.46]].map(([z, x]) => [z, x * side]);
    panel(set, 'y', upperCheek, [2.38, 2.78], 'panel', tag);

    // Circular armored gun-pod elevation trunnion bearing drum on each turret flank.
    set.lathe({ at: [side * 0.98, py, pz], axis: 'x', dir: side, seg: 8, tag, material: 'drab', profile: [
      [-0.02, 0], [-0.02, 0.34], [0.06, 0.34, 1, 'gunmetal'], [0.07, 0]] });
    if (detailed) {
      for (let i = 0; i < 4; i++) {
        const a = i * TAU / 4 + Math.PI / 4;
        set.disc({ at: [side * 1.052, py + 0.24 * Math.cos(a), pz + 0.24 * Math.sin(a)],
          normal: [side, 0, 0], r: 0.024, seg: 5, material: 'steel', tag });
      }
    }

    // Upper turret flank hydraulic conduit & side grab rail.
    box(set, [side < 0 ? -1.03 : 0.99, 2.69, -0.35], [side < 0 ? -0.99 : 1.03, 2.73, 1.32], 'gunmetal', tag);
    box(set, [side < 0 ? -1.06 : 1.02, 2.50, 0.68], [side < 0 ? -1.02 : 1.06, 2.54, 1.24], 'steel', tag);

    // 3-tube stepped canted smoke grenade discharger cluster on each lower turret cheek (aligned with smoke emitter).
    const sx = side * 0.78, [sx0, sx1] = pair(side, 0.56, 0.98);
    box(set, [sx0, 1.62, -1.66], [sx1, 2.02, -1.46], 'panel', tag);
    const tubes = [[-0.09, 1.71, -1.62, -1.91], [0.09, 1.78, -1.60, -1.89], [-0.06, 1.92, -1.58, -1.87]];
    for (const [dx, yc, z0, z1] of tubes) {
      const a = [sx + side * dx, yc, z0], b = [sx + side * (dx + 0.05), yc + 0.075, z1];
      set.tube({ points: [a, b], r: 0.055, seg: 6, material: 'gunmetal', tag });
      const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], len = Math.hypot(...d) || 1;
      set.disc({ at: [b[0] + d[0] / len * 0.003, b[1] + d[1] / len * 0.003, b[2] + d[2] / len * 0.003],
        normal: [d[0] / len, d[1] / len, d[2] / len], r: 0.04, seg: 6, material: 'exhaust', tag });
    }

    // Twin flexible tapered whip antennas at the rear turret corners (slight lean keeps hullBox maxY <= 3.85).
    whip(set, [side * 0.88, 2.82, 1.28], 1.40, { tag, lean: [side * 0.015, 0.03], r: [0.022, 0.009], seg: 4 });
  }

  // Front Tracking Radar Assembly (`radar-track` fragment, priority 60):
  // gimbal yoke, round parabolic phased-array dish, dielectric radome nose and 3 tripod struts.
  const rt = 'radar-track', ry = 2.34, rz = -1.78;
  box(set, [-0.22, ry - 0.20, -1.82], [0.22, ry + 0.20, -1.54], 'gunmetal', rt);
  set.lathe({ at: [0, ry, rz], axis: 'z', dir: -1, seg: detailed ? 12 : 10, tag: rt, material: 'gunmetal', profile: [
    [0.00, 0.00, 0.75, 'gunmetal'], [0.00, 0.30, 0.85, 'gunmetal'], [0.07, 0.44, 1.0, 'drab'],
    [0.12, 0.44, 1.0, 'gunmetal'], [0.07, 0.38, 0.85, 'dark'], [0.06, 0.16, 0.9, 'radome'],
    [0.24, 0.09, 1.0, 'radome'], [0.30, 0.00, 1.0, 'steel'],
  ] });
  for (let i = 0; i < 3; i++) {
    const a = i * TAU / 3 + Math.PI / 6;
    set.tube({ points: [[Math.cos(a) * 0.38, ry + Math.sin(a) * 0.38, rz - 0.10], [0, ry, rz - 0.26]],
      r: 0.015, seg: 4, material: 'steel', tag: rt });
  }
  if (detailed) {
    for (let i = 0; i < 6; i++) {
      const a = i * TAU / 6;
      set.disc({ at: [Math.cos(a) * 0.42, ry + Math.sin(a) * 0.42, rz - 0.123],
        normal: [0, 0, -1], r: 0.018, seg: 5, material: 'steel', tag: rt });
    }
  }

  // Front-Left Electro-Optical (EO) & Laser Rangefinder Sensor Turret (ahead of roof recog plate).
  set.lathe({ at: [-0.56, 2.98, -0.96], axis: 'y', seg: 6, tag, material: 'gunmetal',
    profile: [[0, 0], [0, 0.14], [0.07, 0.14], [0.08, 0]] });
  box(set, [-0.71, 3.05, -1.11], [-0.41, 3.25, -0.82], 'panel', tag);
  box(set, [-0.72, 3.22, -1.16], [-0.40, 3.26, -1.04], 'drab', tag);
  box(set, [-0.69, 3.08, -1.125], [-0.43, 3.21, -1.105], 'dark', tag);
  set.disc({ at: [-0.61, 3.15, -1.128], normal: [0, 0, -1], r: 0.055, seg: 8, material: 'steel', tag });
  set.disc({ at: [-0.48, 3.15, -1.128], normal: [0, 0, -1], r: 0.032, seg: 8, material: 'screen', tag });

  // Commander cupola (open ring for exposed crew), vision periscopes, folded hatch lid and circular RWS pintle socket.
  set.lathe({ at: [0.60, 2.98, 0.55], axis: 'y', seg: 10, tag, material: 'panel', profile: [
    [0, 0.34, 0.8], [0.08, 0.34, 1], [0.12, 0.30, 1], [0.12, 0.23, 1, 'dark'], [0, 0.23, 0.6, 'dark'],
  ] });
  for (let i = 0; i < 3; i++) {
    const a = -0.65 + i * 0.65;
    const px = 0.60 + Math.sin(a) * 0.31, pz2 = 0.55 - Math.cos(a) * 0.31;
    box(set, [px - 0.045, 3.05, pz2 - 0.045], [px + 0.045, 3.11, pz2 + 0.045], 'dark', tag);
  }
  // Open hatch lid folded flat outboard-rear (keeps center driver eye and roof recog panel completely clear).
  set.lathe({ at: [0.85, 2.98, 0.92], axis: 'y', seg: 8, tag, material: 'panel',
    profile: [[0, 0.24], [0.04, 0.24], [0.055, 0.20], [0.055, 0]] });
  // Circular RWS pintle socket pedestal directly under rws.pivot [0.7, 2.95, 0.55].
  set.lathe({ at: [0.70, 2.86, 0.55], axis: 'y', seg: 8, tag, material: 'gunmetal',
    profile: [[0, 0], [0, 0.11], [0.07, 0.11], [0.09, 0.075], [0.09, 0]] });

  // Domed loader hatch on the left roof and flush low-profile driver hatch ring (<= 3.015 m).
  set.lathe({ at: [-0.56, 2.98, 0.48], axis: 'y', seg: 8, tag, material: 'panel',
    profile: [[0, 0.27, 0.8], [0.06, 0.27], [0.10, 0.21], [0.115, 0]] });
  set.disc({ at: [0, 3.008, 0.70], normal: [0, 1, 0], r: 0.17, inner: 0.13, seg: 8, material: 'dark', tag });

  // Flush radar rotary bearing collar on rear turret roof (below y = 3.04 so 1P views never clip).
  set.lathe({ at: [0, 2.98, 1.10], axis: 'y', seg: 8, tag, material: 'gunmetal',
    profile: [[0, 0], [0, 0.17], [0.045, 0.17], [0.055, 0]] });

  // Rear turret electronics / radar power-pack bustle with side louvers and crisp rear team recog plate.
  box(set, [-0.94, 1.66, 1.38], [0.94, 2.66, 1.54], 'drab', tag);
  box(set, [-0.95, 1.74, 1.48], [0.95, 2.56, 1.55], 'dark', tag);
  for (let y = 1.88; y <= 2.38; y += 0.22) {
    box(set, [-0.92, y, 1.545], [-0.55, y + 0.04, 1.58], 'gunmetal', tag);
    box(set, [0.55, y, 1.545], [0.92, y + 0.04, 1.58], 'gunmetal', tag);
  }
  box(set, [-0.44, 2.02, 1.535], [0.44, 2.38, 1.57], 'recog', tag);
  for (const x of [-0.18, 0.02]) {
    panel(set, 'z', [[x, 2.025], [x + 0.10, 2.025], [x + 0.23, 2.375], [x + 0.13, 2.375]], [1.56, 1.58], 'stripe', tag);
  }
}
