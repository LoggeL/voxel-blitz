// Close-up trim is authored into the existing hull and turret meshes. Every
// detail shares its parent's fragment tag, including the painted accents.
function box(set, min, max, material, tag = null) {
  set.box({ min, max, material, bevel: 0, tag });
}

function panel(set, axis, polygon, range, material, tag, bevel = 0) {
  set.prism({ axis, polygon, range, material, tag, bevel });
}

function pair(side, lo, hi) {
  return side < 0 ? [-hi, -lo] : [lo, hi];
}

export function paintShoulder(turret, side, detailed) {
  const set = turret.rounds;
  function face(polygon, bottom, top, material, bevel) {
    panel(set, 'y', polygon.map(([z, x]) => [z, x * side]), [bottom, top], material, 'turret', bevel);
  }
  // A planar sweep continues the side colour around the corner. The two
  // contrasting ticks pick up the design of the side and rear panels.
  face([[-2.2, 0.39], [-1.22, 1.4], [-1.06, 1.4], [-1.06, 0.39]], 1.65, 2.405, 'paint', 0.1);
  face([[-1.95, 0.42], [-1.09, 1.21], [-0.95, 1.15], [-0.95, 0.42]], 2.36, 2.565, 'panel', 0.08);
  face([[-2.218, 0.425], [-1.248, 1.42], [-1.16, 1.38], [-2.10, 0.42]], 1.83, 2.185, 'recog', 0.03);
  for (const x of [0.55, 0.72]) {
    const z = -2.245 + (x - 0.425) * 0.975;
    face([[z, x], [z + 0.082, x + 0.084], [z + 0.142, x + 0.084], [z + 0.06, x]], 1.835, 2.18, 'stripe');
  }
  if (detailed) {
    face([[-2.09, 0.59], [-1.42, 1.27], [-1.33, 1.24], [-2.02, 0.56]], 2.268, 2.316, 'dark');
  }
}

export function dressTurret(turret, detailed) {
  const set = turret.rounds, tag = 'turret';
  // Three tied-down packs in a low, open rack. Keep the centre line clear
  // above the roof so the view out of the hatch stays unobstructed.
  box(set, [-1.2, 1.83, 1.97], [1.2, 1.96, 2.46], 'dark', tag);
  for (const x of [-0.755, 0, 0.755]) {
    const h = x === 0 ? 2.49 : 2.385;
    panel(set, 'x', [[1.94, 1.98], [1.94, 2.34], [2.05, 2.44], [h - 0.095, 2.44], [h, 2.33], [h, 1.98]],
      [x - 0.355, x + 0.355], x === 0 ? 'drab' : 'canvas', tag, 0.042);
    for (const dx of [-0.205, 0.205]) {
      const centre = x + dx;
      panel(set, 'x', [[1.94, 2.32], [2.05, 2.46], [h - 0.09, 2.46], [h + 0.018, 2.345], [h + 0.018, 1.99], [1.94, 1.99]],
        [centre - 0.038, centre + 0.038], 'dark', tag);
      if (detailed) box(set, [centre - 0.058, 2.195, 2.45], [centre + 0.058, 2.25, 2.475], 'steel', tag);
    }
  }
  box(set, [-1.22, 2.015, 2.445], [1.22, 2.085, 2.50], 'gunmetal', tag);
  box(set, [-0.39, 2.06, 2.485], [0.39, 2.37, 2.53], 'recog', tag);
  for (const x of [-0.155, 0.02]) {
    panel(set, 'z', [[x, 2.065], [x + 0.11, 2.065], [x + 0.26, 2.365], [x + 0.15, 2.365]], [2.52, 2.54], 'stripe', tag);
  }
  for (const side of [-1, 1]) {
    const [x0, x1] = pair(side, 1.395, 1.62);
    const stow = side < 0 ? 'stowage-left' : 'stowage-right';
    for (const z of [0.56, 1.37]) box(set, [x0, 1.83, z], [x1, 2.22, z + 0.07], 'dark', stow);
    const [a, b] = pair(side, 1.125, 1.215);
    box(set, [a, 1.88, 1.93], [b, 2.085, 2.49], 'gunmetal', tag);
    if (detailed) {
      const [x0, x1] = pair(side, 0.595, 0.955);
      for (let i = 0; i < 3; i++) {
        const z = -1.215 - i * 0.135;
        box(set, [x0, 2.495, z], [x1, 2.581, z + 0.063], 'dark', tag);
      }
    }
  }
}

export function dressHull(hull, detailed) {
  const set = hull.rounds;
  // Front fascia, a dark inset intake and towing loops under the lamps.
  panel(set, 'x', [[0.59, -2.63], [0.68, -2.805], [1.012, -2.805], [1.17, -2.69], [1.17, -2.31], [0.59, -2.31]],
    [-1.04, 1.04], 'drab', null, 0.05);
  box(set, [-0.57, 0.76, -2.826], [0.57, 1.035, -2.752], 'rubber');
  for (const y of [0.81, 0.91, 1.01]) box(set, [-0.56, y, -2.845], [0.56, y + 0.03, -2.82], 'gunmetal');
  for (const side of [-1, 1]) {
    const tag = side < 0 ? 'skirt-left' : null;
    const x = side * 0.71;
    box(set, [x - 0.11, 0.47, -2.795], [x + 0.11, 0.835, -2.54], 'dark');
    set.tube({ points: [[x - 0.075, 0.68, -2.775], [x - 0.075, 0.56, -2.905],
      [x + 0.075, 0.56, -2.905], [x + 0.075, 0.68, -2.775]], r: 0.036, seg: 5, material: 'hazard', caps: false });
    // The recess behind the wheels keeps daylight out of the running gear.
    const [lo, hi] = pair(side, 0.95, 1.13);
    box(set, [lo, 0.32, -2.41], [hi, 0.81, 2.41], 'dark');
    const [inner, outer] = pair(side, 1.575, 1.81);
    box(set, [inner, 0.745, -2.295], [outer, 0.825, 2.36], 'gunmetal', tag);
    for (const z of [-1.425, -0.245, 0.935]) {
      panel(set, 'x', [[0.78, z], [0.78, z + 0.051], [1.345, z - 0.085], [1.345, z - 0.136]],
        pair(side, 1.735, 1.818), 'dark', tag);
    }
    for (const z of [-0.97, -0.68]) {
      panel(set, 'x', [[0.86, z], [0.86, z + 0.115], [1.28, z - 0.07], [1.28, z - 0.185]],
        pair(side, 1.77, 1.82), 'stripe', tag);
    }
    const [a, b] = pair(side, 1.005, 1.395);
    for (const y of [1.065, 1.19, 1.315]) box(set, [a, y, 2.947], [b, y + 0.042, 3.023], 'gunmetal');
    const r = side * 0.4;
    box(set, [r - 0.05, 1.44, 2.69], [r + 0.05, 1.818, 3.017], 'seat', 'stowage-rear');
    const [handleA, handleB] = pair(side, 0.5, 0.875);
    set.tube({ points: [[handleA, 1.225, 2.756], [handleA, 1.225, 2.92],
      [handleB, 1.225, 2.92], [handleB, 1.225, 2.756]], r: 0.038, seg: 5, material: 'steel', caps: false });
    if (detailed) {
      for (const z of [-2.08, -1.78, 0.13, 0.72, 1.17, 2.04]) {
        set.disc({ at: [side * 1.811, 1.18, z], normal: [side, 0, 0], r: 0.037, seg: 6, material: 'steel', tag });
      }
      const [x0, x1] = pair(side, 1.145, 1.585);
      box(set, [x0, 1.39, -2.845], [x1, 1.445, -2.55], 'drab');
      const [lampA, lampB] = pair(side, 1.44, 1.565);
      box(set, [lampA, 1.29, -2.811], [lampB, 1.346, -2.744], 'hazard');
      const [flankA, flankB] = pair(side, 1.15, 1.59);
      for (const z of [0.9, 1.84]) box(set, [flankA, 1.54, z], [flankB, 1.81, z + 0.08], 'seat',
        side < 0 ? 'tools-left' : 'tools-right');
    }
  }
}
