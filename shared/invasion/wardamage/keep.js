// Staged war damage for keep, the players' home fortress (line 5). Schema: ./index.js
//
// The fortress breaks from the outside in. Shellfire scars it in the middle waves even while
// the front is still far east; once the fighting is here, something new gives way every wave:
// towers lose their tops, the rampart opens, the motor pool burns, the bunker cracks, and the
// radar, the landmark everyone steers by, comes down last. A lost line finishes every piece.

/** A round gate tower at (x, z) with roof deck `top`; `out` = rubble spot outside the wall. */
function gateTower(id, x, z, top, out, at, finish) {
  const [rx, rz] = out, cap = top + 12;
  const down = finish
    ? [['topple', finish], ['rubble', rx, rz, 3, 2], ['scorch', 0.55]]
    : [['cut', [x - 6, 48, z - 6, x + 6, cap, z + 6]], ['cut', [x + 1, 45, z - 3, x + 6, 47, z + 3]],
      ['rubble', rx, rz, 3, 2], ['scorch', 0.55]];
  return {
    id,
    box: [x - 6, 39, z - 6, x + 6, cap, z + 6],
    anchor: [x, 48, z],
    stages: [
      // A shell through the roof and one through the shaft.
      { at: at[0], fire: 1, ops: [
        ['cut', [x - 1, top + 4, z - 5, x + 5, cap, z + 1]],
        ['cut', [x + 2, 48, z - 1, x + 5, 50, z + 1]],
        ['scorch', 0.3],
      ] },
      // Roof and gallery gone, a ragged bite out of the shaft.
      { at: at[1], fire: 2, ops: [
        ['cut', [x - 6, top - 2, z - 6, x + 6, cap, z + 6]],
        ['cut', [x + 1, top - 5, z - 6, x + 6, top - 3, z]],
        ['erode', 0.08], ['rubble', rx, rz, 2, 1], ['scorch', 0.4],
      ] },
      { at: at[2], fire: 3, ops: down },
    ],
  };
}

export default { sector: 'keep', line: 5, pieces: [
  // The radar on its hill: the biggest landmark and the last big fall.
  {
    id: 'radar',
    box: [62, 46, 86, 84, 84, 108],
    anchor: [75, 55, 95],
    stages: [
      { at: { front: 1, wave: 5, damage: 900 }, fire: 1, ops: [
        ['cut', [72, 78, 86, 84, 84, 92]],
        ['cut', [66, 55, 101, 70, 59, 104]],
        ['scorch', 0.25],
      ] },
      { at: { front: 3, wave: 9, damage: 2800 }, fire: 2, ops: [
        ['cut', [66, 72, 86, 84, 84, 102]],
        ['cut', [62, 55, 99, 75, 60, 108]],
        ['rubble', 69, 107, 3, 2], ['rubble', 80, 98, 3, 2], ['scorch', 0.45],
      ] },
      { at: { front: 4, wave: 12, damage: 6500, lost: true }, fire: 3, ops: [
        ['topple', 'west'],
        ['crater', 75, 94, 4], ['rubble', 66, 94, 4, 2], ['scorch', 0.6],
      ] },
    ],
  },

  // The Long Watch beacon: loses its crown, then its upper half, ends as a burning stump.
  {
    id: 'beacon',
    box: [94, 39, 198, 110, 67, 214],
    anchor: [108, 44, 206],
    stages: [
      { at: { front: 1, wave: 7, damage: 900 }, fire: 2, ops: [
        ['cut', [101, 61, 199, 108, 67, 207]],
        ['cut', [105, 52, 203, 108, 55, 207]],
        ['scorch', 0.3],
      ] },
      { at: { front: 3, wave: 12, damage: 2800 }, fire: 3, ops: [
        ['cut', [94, 55, 198, 110, 67, 214]],
        ['cut', [101, 50, 205, 110, 54, 214]],
        ['rubble', 108, 210, 2, 2], ['erode', 0.06], ['scorch', 0.45],
      ] },
      { at: { front: 5, damage: 5500, lost: true }, fire: 3, ops: [
        ['cut', [94, 47, 198, 110, 67, 214]],
        ['rubble', 108, 211, 3, 2], ['rubble', 97, 200, 3, 2], ['scorch', 0.6],
      ] },
    ],
  },

  // The bastion bunker cracks open along its roof; with its last stage the flag comes down.
  {
    id: 'bunker',
    box: [100, 42, 114, 130, 65, 153],
    anchor: [114, 48, 125],
    stages: [
      { at: { front: 1, wave: 9, damage: 900 }, fire: 1, ops: [
        ['cut', [104, 57, 120, 108, 65, 122]],
        ['cut', [116, 48, 118, 123, 48, 124]],
        ['scorch', 0.3],
      ] },
      { at: { front: 3, damage: 2600 }, fire: 2, ops: [
        ['cut', [104, 48, 120, 108, 65, 122]],
        ['cut', [111, 46, 118, 112, 48, 122]],
        ['cut', [112, 46, 122, 114, 48, 125]],
        ['cut', [114, 46, 125, 116, 48, 128]],
        ['cut', [115, 46, 128, 117, 48, 132]],
        ['cut', [121, 43, 122, 123, 46, 126]],
        ['rubble', 125, 124, 2, 1], ['scorch', 0.45],
      ] },
      { at: { front: 5, damage: 5500, lost: true }, fire: 3, ops: [
        ['cut', [108, 46, 120, 120, 49, 130]],
        ['cut', [119, 45, 117, 123, 49, 133]],
        ['cut', [127, 46, 149, 127, 58, 153]],
        ['rubble', 113, 125, 4, 1], ['rubble', 125, 130, 2, 1], ['erode', 0.15], ['scorch', 0.6],
      ] },
    ],
  },

  // The bridge over the main gate: parapets, then a gap in the deck, then no bridge.
  {
    id: 'gate-bridge',
    box: [198, 39, 151, 206, 58, 169],
    anchor: [205, 43, 152],
    stages: [
      { at: { front: 1, wave: 8, damage: 700 }, fire: 1, ops: [
        ['cut', [203, 52, 155, 203, 54, 161]],
        ['cut', [200, 52, 161, 200, 54, 165]],
        ['scorch', 0.35],
      ] },
      { at: { front: 2, damage: 2000 }, fire: 2, ops: [
        // Most of the span drops at once; only stubs stay on the towers, clear of the lane.
        ['cut', [199, 49, 155, 204, 56, 165]],
        ['erode', 0.1], ['scorch', 0.45],
      ] },
      { at: { front: 4, damage: 4200, lost: true }, fire: 2, ops: [
        ['cut', [198, 48, 152, 205, 58, 168]],
        ['scorch', 0.6],
      ] },
    ],
  },

  // The six round gate towers, north to south.
  gateTower('north-tower-outer', 173, 106, 53, [177, 101], [
    { front: 1, wave: 3, damage: 500 }, { front: 2, damage: 1500 }, { front: 3, damage: 3500, lost: true },
  ], 'north'),
  gateTower('north-tower-inner', 192, 126, 53, [197, 123], [
    { front: 1, wave: 10, damage: 500 }, { front: 2, damage: 1600 }, { front: 5, damage: 3800, lost: true },
  ]),
  gateTower('main-tower-north', 200, 147, 56, [204, 142], [
    { front: 1, wave: 10, damage: 700 }, { front: 2, damage: 2000 }, { front: 4, damage: 4500, lost: true },
  ]),
  gateTower('main-tower-south', 200, 173, 56, [204, 178], [
    { front: 2, wave: 10, damage: 700 }, { front: 3, damage: 2000 }, { front: 5, damage: 4500, lost: true },
  ], 'south'),
  gateTower('south-tower-inner', 192, 194, 53, [197, 197], [
    { front: 1, wave: 7, damage: 500 }, { front: 3, damage: 1600 }, { front: 4, damage: 3800, lost: true },
  ]),
  gateTower('south-tower-outer', 173, 214, 53, [177, 219], [
    { front: 2, wave: 10, damage: 500 }, { front: 3, damage: 1500 }, { front: 5, damage: 3500, lost: true },
  ], 'south'),

  // Rampart between the north gate and the main gate: chipped, notched, then breached to the bailey.
  {
    id: 'curtain-north',
    box: [187, 37, 131, 207, 53, 142],
    anchor: [194, 47, 142],
    stages: [
      { at: { front: 1, wave: 6, damage: 700 }, fire: 1, ops: [
        ['erode', 0.2], ['crater', 204, 135, 3], ['scorch', 0.3],
      ] },
      { at: { front: 2, damage: 2200 }, fire: 2, ops: [
        ['cut', [191, 45, 134, 202, 53, 139], 'rock'],
        ['rubble', 202, 137, 3, 2], ['scorch', 0.45],
      ] },
      { at: { front: 4, damage: 4800, lost: true }, fire: 3, ops: [
        ['cut', [188, 43, 133, 203, 53, 141], 'rock'],
        ['rubble', 203, 136, 4, 2], ['rubble', 190, 137, 2, 1], ['scorch', 0.6],
      ] },
    ],
  },

  // The same stretch on the south side, a wave or two behind.
  {
    id: 'curtain-south',
    box: [187, 37, 178, 207, 53, 189],
    anchor: [194, 47, 188],
    stages: [
      { at: { front: 1, wave: 10, damage: 700 }, fire: 1, ops: [
        ['erode', 0.2], ['crater', 204, 185, 3], ['scorch', 0.3],
      ] },
      { at: { front: 3, damage: 2200 }, fire: 2, ops: [
        ['cut', [191, 45, 181, 202, 53, 186], 'rock'],
        ['rubble', 202, 183, 3, 2], ['scorch', 0.45],
      ] },
      { at: { front: 5, damage: 4800, lost: true }, fire: 3, ops: [
        ['cut', [188, 43, 179, 203, 53, 187], 'rock'],
        ['rubble', 203, 184, 4, 2], ['rubble', 190, 183, 2, 1], ['scorch', 0.6],
      ] },
    ],
  },

  // Plaster barracks north of the post.
  {
    id: 'barracks-north',
    box: [124, 42, 99, 149, 54, 114],
    anchor: [136, 45, 106],
    stages: [
      { at: { front: 1, wave: 6, damage: 500 }, fire: 1, ops: [
        ['cut', [130, 47, 101, 136, 54, 107]],
        ['cut', [141, 47, 106, 144, 54, 112]],
        ['scorch', 0.3],
      ] },
      { at: { front: 2, wave: 11, damage: 1800 }, fire: 2, ops: [
        ['cut', [124, 47, 99, 149, 54, 114]],
        ['cut', [137, 43, 108, 142, 46, 111]],
        ['rubble', 140, 113, 2, 1], ['erode', 0.08], ['scorch', 0.45],
      ] },
      { at: { front: 4, damage: 4000, lost: true }, fire: 3, ops: [
        ['cut', [124, 45, 99, 149, 54, 114]],
        ['cut', [137, 43, 99, 149, 54, 114]],
        ['rubble', 142, 106, 4, 1], ['rubble', 131, 106, 3, 1], ['scorch', 0.6],
      ] },
    ],
  },

  // Brick barracks south of the post.
  {
    id: 'barracks-south',
    box: [117, 41, 208, 142, 53, 224],
    anchor: [129, 45, 216],
    stages: [
      { at: { front: 1, wave: 9, damage: 500 }, fire: 1, ops: [
        ['cut', [127, 46, 213, 133, 53, 220]],
        ['cut', [120, 46, 210, 123, 53, 215]],
        ['scorch', 0.3],
      ] },
      { at: { front: 2, damage: 1800 }, fire: 2, ops: [
        ['cut', [117, 47, 208, 142, 53, 224]],
        ['cut', [124, 43, 211, 129, 46, 213]],
        ['rubble', 127, 209, 2, 1], ['erode', 0.08], ['scorch', 0.45],
      ] },
      { at: { front: 5, damage: 4000, lost: true }, fire: 3, ops: [
        ['cut', [117, 45, 208, 142, 53, 224]],
        ['crater', 134, 216, 3], ['rubble', 124, 216, 3, 1], ['scorch', 0.6],
      ] },
    ],
  },

  // Motor pool: the two Nissen huts.
  {
    id: 'motor-huts',
    box: [32, 39, 266, 65, 51, 291],
    anchor: [48, 44, 279],
    stages: [
      { at: { front: 1, wave: 4, damage: 500 }, fire: 2, ops: [
        ['cut', [36, 45, 274, 43, 50, 279]],
        ['cut', [54, 45, 280, 61, 50, 285]],
        ['scorch', 0.35],
      ] },
      { at: { front: 2, wave: 11, damage: 1600 }, fire: 3, ops: [
        ['cut', [32, 45, 266, 48, 51, 285]],
        ['cut', [49, 46, 266, 65, 51, 277]],
        ['rubble', 40, 276, 3, 1], ['scorch', 0.55],
      ] },
      { at: { front: 3, damage: 3500, lost: true }, fire: 3, ops: [
        ['cut', [32, 43, 266, 65, 51, 291]],
        ['rubble', 40, 280, 4, 2], ['rubble', 57, 279, 4, 2], ['crater', 49, 286, 3], ['scorch', 0.7],
      ] },
    ],
  },

  // Motor pool: the fuel silos.
  {
    id: 'motor-silos',
    box: [74, 39, 265, 93, 58, 287],
    anchor: [82, 45, 277],
    stages: [
      { at: { front: 1, wave: 8, damage: 500 }, fire: 2, ops: [
        ['cut', [75, 45, 279, 78, 49, 283]],
        ['cut', [89, 44, 274, 92, 47, 278]],
        ['scorch', 0.4],
      ] },
      { at: { front: 2, damage: 1500 }, fire: 3, ops: [
        ['cut', [74, 49, 265, 93, 58, 287]],
        ['cut', [74, 44, 268, 79, 48, 273]],
        ['rubble', 75, 276, 2, 1], ['scorch', 0.55],
      ] },
      { at: { front: 4, damage: 3500, lost: true }, fire: 3, ops: [
        ['cut', [74, 44, 265, 93, 58, 287]],
        ['crater', 85, 283, 3], ['rubble', 80, 276, 4, 2], ['scorch', 0.7],
      ] },
    ],
  },

  // Motor pool: the water tower goes over to the west, clear of the vehicle pads.
  {
    id: 'water-tower',
    box: [20, 41, 243, 31, 62, 254],
    anchor: [26, 45, 249],
    stages: [
      { at: { front: 2, wave: 8, damage: 400 }, fire: 1, ops: [
        ['cut', [27, 53, 247, 31, 56, 252]],
        ['scorch', 0.35],
      ] },
      { at: { front: 3, wave: 11, damage: 1400 }, fire: 2, ops: [
        ['cut', [20, 55, 243, 31, 62, 254]],
        ['erode', 0.1], ['scorch', 0.45],
      ] },
      { at: { front: 4, wave: 12, damage: 2800, lost: true }, fire: 2, ops: [
        ['topple', 'west'],
        ['rubble', 21, 249, 3, 2], ['scorch', 0.6],
      ] },
    ],
  },

  // Helipad control tower: antenna, then the cab, then the shaft.
  {
    id: 'control-tower',
    box: [24, 38, 73, 36, 68, 86],
    anchor: [33, 42, 79],
    stages: [
      { at: { front: 1, wave: 5, damage: 600 }, fire: 1, ops: [
        ['cut', [28, 58, 77, 32, 68, 81]],
        ['cut', [30, 52, 74, 35, 57, 79]],
        ['scorch', 0.25],
      ] },
      { at: { front: 3, wave: 11, damage: 1800 }, fire: 2, ops: [
        ['cut', [24, 51, 73, 36, 68, 86]],
        ['rubble', 34, 84, 2, 1], ['erode', 0.06], ['scorch', 0.45],
      ] },
      { at: { front: 5, damage: 3500, lost: true }, fire: 3, ops: [
        ['topple', 'west'],
        ['rubble', 26, 79, 3, 2], ['scorch', 0.6],
      ] },
    ],
  },
] };
