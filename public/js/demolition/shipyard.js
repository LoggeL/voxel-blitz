// West Quay. Positive Z faces the apron, the water is behind the hall.
// Shortcuts place the visitor in the same yard. Only reset repairs the site.
export const STATIONS = [
  [-4.35, 0, 2.68, 0, -0.036],
  [1.8, 0, 2.35, 0, -0.04],
  [-13, 0, 6.1, 0, -0.085],
  [5.1, 0, 2.32, 0, -0.13],
  [11, 0, 8.85, 0, -0.14],
  [-12, 2.52, -8, 0, -1.06],
];
const horizontal = [-Math.PI / 2, 0, 0];

/** The signal tower falls away from the blow, and always drifts a little to the west: its gantry sits off centre. */
export function towerFall([x, z] = [0, -1]) {
  const length = Math.hypot(x, z);
  const [dx, dz] = length > 0.2 ? [x / length, z / length] : [0, -1];
  return { velocity: [dx * 4.2 - 1.6, 0.05, dz * 4.2], spin: [dz * 0.84, 0.04, 0.05 - dx * 0.84] };
}

export function buildYard(yard) {
  function panel(kind, finish, pos, size, options = {}) {
    return yard.add({ kind, finish, pos, size, ...options });
  }
  function frame(pos, boxes, options = {}) {
    return yard.add({ kind: 'metal', pos, boxes, ...options });
  }
  function post(x, z, h = 3.65, finish = 'post', width = 0.62) {
    return panel('stone', finish, [x, h / 2, z], [width, h, width], { bearing: true });
  }
  function rail(x, y, z, length, options) {
    const boxes = [
      [[0, 0.44, 0], [length, 0.07, 0.07], 'yellow'],
      [[0, -0.07, 0], [length, 0.045, 0.045], 'gunmetal'],
    ];
    const n = Math.ceil(length / 1.35);
    for (let i = 0; i <= n; i++) boxes.push([[(i / n - 0.5) * (length - 0.12), 0, 0], [0.055, 0.94, 0.055], 'gunmetal']);
    return frame([x, y + 0.47, z], boxes, options);
  }

  // The concrete core and the glazed ticket hall have separate piers.
  const posts = [];
  for (const x of [-7.58, -0.97, 5.1, 11.1]) {
    posts.push([post(x, 0), post(x, -5.7)]);
  }
  const decks = [];
  // Every pane of the ticket hall, the middle bay.
  const panes = [];
  for (let i = 0; i < 3; i++) {
    const x0 = posts[i][0].pos[0],
      x1 = posts[i + 1][0].pos[0];
    const x = (x0 + x1) / 2,
      w = x1 - x0 - 0.018;
    const supports = [...posts[i], ...posts[i + 1]];
    // A construction joint divides the exposed canopy lengthwise.
    // Sever either front support and that half pivots over its back pier.
    const halfBay = i === 2;
    if (halfBay) {
      const right = panel('stone', 'slab', [x + w / 4, 3.91, -2.85], [w / 2 - 0.085, 6.9, 0.51], {
        supports: posts[3],
        minimum: 2,
        rot: horizontal,
        heavy: true,
        spin: [-0.46, 0, 0.32],
        delay: 0.34,
      });
      frame(
        [x + w / 4, 3.97, 0.641],
        [
          [[0, 0, 0], [w / 2, 0.55, 0.09], 'teal'],
          [[0, 0.21, 0.062], [w / 2, 0.09, 0.04], 'yellow', null, true],
        ],
        { supports: [right], breakaway: true }
      );
      rail(x + w / 4, 4.17, 0.43, w / 2, { supports: [right], breakaway: true });
      decks.push(right);
    }
    const length = halfBay ? w / 2 - 0.085 : w;
    const center = halfBay ? x - w / 4 : x;
    const slab = panel('stone', 'slab', [center, 3.91, -2.85], [length, 6.9, 0.51], {
      supports: halfBay ? posts[2] : supports,
      minimum: halfBay ? 2 : 3,
      rot: horizontal,
      heavy: true,
      spin: [-0.48, 0, halfBay ? 0 : -0.47],
      delay: 0.34,
    });
    decks.push(slab);
    const hold = { supports: [slab], breakaway: true };
    frame(
      [center, 3.97, 0.641],
      [
        [[0, 0, 0], [length - 0.01, 0.55, 0.09], 'teal'],
        [[0, 0.21, 0.062], [length - 0.01, 0.09, 0.04], 'yellow', null, true],
        [[0, -0.22, 0.07], [length - 0.01, 0.05, 0.06], 'gunmetal', null, true],
      ],
      hold
    );
    rail(center, 4.17, 0.43, length, hold);
    if (i === 2) continue;
    const width = w - 0.62;
    if (i === 0) {
      panel('stone', 'wall', [x, 1.82, 0], [width, 3.64, 0.33]);
      panel('stone', 'side', [-7.58, 1.82, -2.85], [5.06, 3.64, 0.29], { rot: [0, Math.PI / 2, 0] });
    } else {
      const boxes = [[[0, 1.22, 0], [width, 0.11, 0.14], 'gunmetal']];
      for (let j = 1; j < 3; j++) boxes.push([[(j / 3 - 0.5) * width, 0, 0], [0.085, 3.64, 0.14], 'gunmetal']);
      frame([x, 1.82, 0], boxes, { supports: [posts[i][0], posts[i + 1][0]] });
      for (let j = 0; j < 3; j++) {
        const c = x + ((j - 1) * width) / 3;
        panes.push(
          panel('glass', 'window', [c, 1.49, 0], [width / 3 - 0.09, 2.967, 0.045], { shatter: true }),
          panel('glass', 'glass', [c, 3.364, 0], [width / 3 - 0.09, 0.52, 0.045], { shatter: true })
        );
      }
    }
    // Continuous glass behind the wall, divided by thin anodised frames.
    const back = [];
    for (let j = 0; j < 4; j++) {
      const c = x + ((j - 1.5) * width) / 4;
      const pane = panel('glass', 'window', [c, 1.81, -5.7], [width / 4 - 0.074, 3.61, 0.045], { shatter: true });
      if (i === 1) panes.push(pane);
      if (j < 3) back.push([[((j - 1) * width) / 4, 0, 0], [0.065, 3.64, 0.11], 'gunmetal']);
    }
    frame([x, 1.82, -5.7], back, { supports: [posts[i][1], posts[i + 1][1]] });
    // An upper lookout rides separately on each bay. Its tinted windows
    // and columns lose their bearings when the floor goes.
    const upper = [];
    for (const side of [-1, 1])
      for (const z of [-5.45, -1.48]) {
        upper.push(
          panel('stone', 'teal', [x + side * (w / 2 - 0.23), 5.66, z], [0.4, 2.98, 0.43], { bearing: true, ...hold })
        );
      }
    for (let j = 0; j < 4; j++) {
      const c = x + ((j - 1.5) * (w - 0.89)) / 4;
      const pane = panel('glass', 'glass', [c, 5.66, -1.49], [(w - 0.89) / 4 - 0.04, 2.96, 0.06], { shatter: true, ...hold });
      if (i === 1) panes.push(pane);
    }
    panel('stone', i ? 'side' : 'upper', [x, 5.66, -5.43], [w - 0.89, 2.97, 0.22], hold);
    const roof = panel('stone', 'slab', [x, 7.36, -3.18], [w, 5.96, 0.4], {
      supports: upper,
      minimum: 3,
      heavy: true,
      rot: horizontal,
      delay: 0.17,
      spin: [-0.31, 0, 0.52],
    });
    frame(
      [x, 7.36, -0.19],
      [
        [[0, 0, 0], [w, 0.43, 0.13], 'orange'],
        [[0, 0.21, 0], [w, 0.08, 0.19], 'cream'],
      ],
      { supports: [roof] }
    );
    panel('metal', i ? 'quay' : 'brand', [x, 6.62, -1.34], [w - 0.55, 0.82, 0.12], { supports: [roof], shatter: true });
  }

  // Narrow plank spans for the shutter on the wooden kiosk.
  const legs = [];
  for (const x of [-15.25, -10.75])
    for (const z of [3.8, 0.65]) {
      legs.push(panel('wood', 'wood', [x, 1.55, z], [3.1, 0.24, 0.25], { bearing: true, rot: [0, 0, Math.PI / 2] }));
    }
  const kiosk = panel('metal', 'teal', [-13, 3.24, 2.24], [5.2, 3.91, 0.26], {
    supports: legs,
    minimum: 3,
    rot: horizontal,
    heavy: true,
  });
  const ends = { supports: [legs[0], legs[2]] };
  const shutter = [];
  for (let i = 0; i < 12; i++) {
    shutter.push(
      panel('wood', i % 3 === 0 ? 'plankDark' : 'plank', [-13, 0.135 + i * 0.254, 3.8], [4.25, 0.245, 0.097], ends)
    );
  }
  for (const x of [-15.25, -10.75])
    for (let i = 0; i < 6; i++) {
      panel('wood', 'wood', [x, 0.16 + i * 0.3, 2.22], [2.86, 0.285, 0.13], { rot: [0, Math.PI / 2, 0] });
    }
  panel('wood', 'tackle', [-13, 2.97, 4.19], [4.91, 0.59, 0.19], { supports: [kiosk], shatter: true });
  frame([-13, 0.92, 4.02], [[[0, 0, 0], [4.9, 0.12, 0.43], 'oak']], ends);
  // Public stairs ascend to a glazed inspection bridge above the basin.
  const steps = [];
  for (let k = 0; k < 12; k++)
    steps.push(
      [[0, 0.105 + k * 0.21, -k * 0.38], [2.34, 0.21, 0.38], 'cream'],
      [[0, 0.209 + k * 0.21, 0.156 - k * 0.38], [2.34, 0.014, 0.052], 'yellow', null, true]
    );
  frame([-12, 0, -2.2], steps, { permanent: true });
  const bridge = [];
  for (let i = 0; i < 5; i++) {
    const z = -7.265 - i * 1.52;
    const s = [post(-13.14, z - 0.704, 2.37, 'teal', 0.24), post(-10.86, z - 0.704, 2.37, 'teal', 0.24)];
    const supports = { supports: s };
    frame(
      [-12, 2.39, z],
      [
        [[0, 0, -0.7], [2.52, 0.11, 0.12], 'gunmetal'],
        [[-1.15, 0, 0], [0.14, 0.11, 1.52], 'teal'],
        [[1.15, 0, 0], [0.14, 0.11, 1.52], 'teal'],
      ],
      supports
    );
    bridge.push(
      panel('glass', 'floorGlass', [-12, 2.48, z], [2.16, 1.38, 0.074], { rot: horizontal, shatter: true, ...supports })
    );
    for (const x of [-13.14, -10.86]) {
      panel('glass', 'glass', [x, 3, z], [1.44, 0.95, 0.04], { rot: [0, Math.PI / 2, 0], shatter: true, ...supports });
      frame(
        [x, 3, z],
        [
          [[0, 0, -0.72], [0.066, 1.1, 0.066], 'gunmetal'],
          [[0, 0.54, 0], [0.085, 0.06, 1.52], 'yellow'],
        ],
        supports
      );
    }
  }

  // Signal tower, one compound rigid body. The gantry is slightly off
  // centre; letting go of the striped pedestal tips it towards the apron.
  const base = panel('stone', 'hazard', [11, 1, 6.4], [1.47, 2, 1.47], { bearing: true });
  const steel = [];
  for (const sx of [-1, 1])
    for (const sz of [-1, 1]) {
      steel.push([[sx * 0.69, 0, sz * 0.69], [0.14, 10, 0.14], 'orange']);
    }
  for (let i = 0; i < 6; i++) {
    const y = i * 2 - 5;
    for (const side of [-1, 1]) {
      steel.push(
        [[0, y, side * 0.69], [1.48, 0.117, 0.12], 'orange'],
        [[side * 0.69, y, 0], [0.12, 0.117, 1.48], 'orange']
      );
      if (i === 5) continue;
      const flip = (i % 2 ? 1 : -1) * side;
      steel.push(
        [[0, y + 1, side * 0.69], [0.1, 2.42, 0.09], 'yellow', [0, 0, flip * 0.605]],
        [[side * 0.69, y + 1, 0], [0.09, 2.42, 0.1], 'yellow', [-flip * 0.605, 0, 0]]
      );
    }
  }
  for (let j = 0; j < 28; j++) steel.push([[0, -4.88 + j * 0.35, 0.776], [0.49, 0.045, 0.05], 'gunmetal', null, true]);
  for (const x of [-0.25, 0.25]) steel.push([[x, 0, 0.785], [0.05, 10, 0.05], 'cream', null, true]);
  steel.push(
    [[0, 5.14, -0.34], [3.22, 0.26, 3.45], 'gunmetal'],
    [[0, 5.65, -0.84], [2.1, 1.03, 1.7], 'orange'],
    [[0, 6.45, -0.84], [1.97, 0.72, 1.6], 'blue'],
    [[0, 6.92, -0.84], [2.15, 0.22, 1.77], 'cream'],
    [[0, 7.82, -0.84], [0.084, 1.7, 0.084], 'gunmetal'],
    [[0, 8.71, -0.84], [0.22, 0.23, 0.22], 'red']
  );
  for (const z of [-1.97, 1.32]) {
    for (const x of [-1.54, 0, 1.54]) steel.push([[x, 5.79, z], [0.06, 1.07, 0.06], 'yellow', null, true]);
    steel.push([[0, 6.33, z], [3.15, 0.06, 0.06], 'yellow', null, true]);
  }
  const tower = frame([11, 7.06, 6.4], steel, {
    heavy: true,
    cabin: true,
    supports: [base],
    delay: 0.23,
    lever: 6,
    fell: towerFall,
  });
  yard.step();
  return { tower, base, decks, posts, kiosk, panes, shutter, bridge };
}
