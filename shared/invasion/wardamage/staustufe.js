// Staged war damage for staustufe (line 4, the dam). Schema: ./index.js
//
// The players' own dam comes apart in this order while line 4 is the front:
//   front 1  first scars everywhere the horde arrives: basin, switchyard, face, serpentines
//   front 2  crest and towers catch fire, the switchyard and silos are wrecked, the roof of the turbine hall falls in
//   front 3  the north pylon comes down into the switchyard, the galleries are blown open, the crest cracks
//   front 4  the north gate tower goes over, the south pylon crashes onto the turbine hall, the hall caves in
//   front 5  the dam loses its north chunk, the intake tower topples into the lake, both galleries are gone
//   front 6  the crest bridge over the spillway drops out, the south chunk and the last towers follow
// Global waves bring lighter shelling before the line is the front; losing the line finishes most of it.
// Coordinates are voxels of the generated map (sector file: shared/world/longwatch/sectors/staustufe.js).
// Cuts leave the upstream 7 m of the crest road standing, and rubble stays off the three lanes.

/** A stage that fires on the nth wave fought here, on explosion damage, or (unless `lost` is off) when the line falls. */
const stage = (front, damage, fire, ops, { wave, lost = true } = {}) => ({
  at: { front, damage, ...(wave ? { wave } : {}), ...(lost ? { lost: true } : {}) },
  fire,
  ops,
});
const cut = (x0, y0, z0, x1, y1, z1) => ['cut', [x0, y0, z0, x1, y1, z1]];
const rubble = (x, z, radius, height) => ['rubble', x, z, radius, height];
const crater = (x, z, radius) => ['crater', x, z, radius];
const scorch = fraction => ['scorch', fraction];
const erode = fraction => ['erode', fraction];
const topple = dir => ['topple', dir];

const pieces = [
  // ---- the dam itself: the biggest landmark gets the biggest moments ----
  {
    id: 'spillway-bridge',
    box: [332, 47, 150, 343, 59, 170],
    anchor: [337, 56, 152],
    stages: [
      stage(2, 800, 1, [scorch(0.35), erode(0.07)], { wave: 10 }),
      // The downstream half of the span and a sluice hoist drop out.
      stage(4, 2500, 2, [cut(338, 48, 156, 342, 59, 163), cut(338, 55, 153, 341, 59, 157), rubble(339, 151, 1, 1)]),
      // The whole span is gone: two burning stubs over the chute.
      stage(6, 6500, 3, [cut(332, 47, 153, 342, 59, 167), rubble(337, 151, 2, 1), rubble(337, 169, 2, 1)]),
    ],
  },
  {
    id: 'crest-north',
    box: [334, 43, 92, 358, 58, 118],
    anchor: [341, 55, 106],
    stages: [
      stage(1, 700, 1, [scorch(0.3), erode(0.04), cut(340, 54, 100, 342, 54, 102), cut(338, 54, 112, 340, 54, 113)], { wave: 8 }),
      // Cracks run through the road and a bite is missing from the parapet.
      stage(3, 2200, 2, [
        cut(338, 54, 97, 338, 54, 102), cut(339, 54, 102, 339, 54, 108), cut(340, 54, 108, 341, 54, 114), cut(342, 54, 110, 345, 54, 110),
        cut(346, 51, 102, 351, 57, 107), rubble(355, 105, 3, 2),
      ]),
      // A 14 m chunk of the dam breaks off and lies at its foot.
      stage(5, 5500, 3, [
        cut(343, 50, 99, 353, 58, 113), cut(344, 46, 101, 355, 50, 111), cut(346, 42, 103, 357, 46, 109),
        rubble(358, 106, 4, 3), rubble(355, 114, 3, 2), rubble(340, 107, 2, 1),
      ]),
    ],
  },
  {
    id: 'crest-south',
    box: [336, 43, 197, 360, 58, 229],
    anchor: [342, 55, 214],
    stages: [
      stage(2, 700, 1, [scorch(0.3), erode(0.04), cut(341, 54, 204, 343, 54, 206), cut(343, 54, 221, 345, 54, 223)], { wave: 11 }),
      stage(4, 2200, 2, [
        cut(342, 54, 199, 342, 54, 205), cut(343, 54, 205, 343, 54, 211), cut(344, 54, 211, 344, 54, 214), cut(341, 54, 219, 346, 54, 219),
        cut(347, 51, 210, 352, 57, 216), rubble(355, 213, 3, 1),
      ]),
      stage(6, 5500, 3, [
        cut(345, 50, 207, 355, 58, 222), cut(346, 46, 209, 356, 50, 220), cut(348, 42, 211, 358, 46, 218),
        rubble(358, 215, 4, 2), rubble(341, 214, 2, 1),
      ]),
    ],
  },
  {
    id: 'gallery-north',
    box: [340, 38, 119, 356, 56, 140],
    anchor: [351, 42, 128],
    stages: [
      stage(2, 500, 1, [scorch(0.35), erode(0.03)], { wave: 10 }),
      // Two shell holes punch through the face into the passage.
      stage(3, 1600, 2, [cut(344, 42, 124, 354, 46, 128), cut(344, 42, 133, 353, 45, 137), rubble(356, 126, 2, 1), rubble(355, 135, 2, 1)]),
      // Blown open to the sky, from the gallery floor to the crest lip.
      stage(5, 3800, 2, [cut(343, 42, 121, 356, 58, 131), cut(344, 42, 132, 355, 50, 139), rubble(357, 126, 4, 3), rubble(356, 136, 3, 2)]),
    ],
  },
  {
    id: 'gallery-south',
    box: [340, 38, 180, 357, 56, 196],
    anchor: [351, 43, 186],
    stages: [
      stage(1, 500, 1, [scorch(0.35), erode(0.03)], { wave: 10 }),
      stage(2, 1500, 2, [cut(344, 42, 182, 354, 46, 186), rubble(355, 184, 2, 1)]),
      stage(5, 3500, 2, [cut(343, 42, 180, 356, 58, 189), cut(344, 43, 190, 355, 50, 196), rubble(355, 182, 3, 2), rubble(353, 193, 2, 1)]),
    ],
  },
  {
    id: 'gate-tower-north',
    box: [331, 55, 140, 343, 81, 150],
    anchor: [337, 57, 145],
    stages: [
      stage(1, 700, 1, [scorch(0.3), erode(0.08)], { wave: 9 }),
      // Roof and mast gone, the downstream wall blown in.
      stage(3, 2000, 2, [cut(331, 70, 140, 343, 81, 151), cut(340, 56, 142, 343, 64, 147)]),
      // The tower goes over the face towards the silos.
      stage(4, 4500, 3, [topple('east'), rubble(337, 145, 2, 1), rubble(349, 144, 3, 2)]),
    ],
  },
  {
    id: 'gate-tower-south',
    box: [331, 55, 170, 343, 81, 180],
    anchor: [337, 57, 175],
    stages: [
      stage(2, 700, 1, [scorch(0.3), erode(0.08)], { wave: 10 }),
      // Sheared off at a slant, one corner torn out.
      stage(4, 2000, 2, [cut(331, 67, 169, 343, 81, 174), cut(331, 71, 175, 343, 81, 181), cut(331, 56, 176, 334, 64, 181)]),
      // Cut down to a smoking stump.
      stage(6, 4500, 3, [cut(330, 59, 169, 344, 82, 181), erode(0.12), rubble(337, 175, 2, 1)], { lost: false }),
    ],
  },
  {
    id: 'intake-tower',
    box: [303, 55, 111, 317, 82, 125],
    anchor: [310, 56, 118],
    stages: [
      stage(2, 600, 1, [scorch(0.25), erode(0.08)], { wave: 9 }),
      // The cone roof is gone and the shaft is torn open towards the post.
      stage(3, 1800, 2, [cut(303, 66, 111, 317, 82, 125), cut(306, 59, 120, 314, 65, 125)]),
      // It topples north into the lake and takes the footbridge with it.
      stage(5, 4000, 2, [topple('north'), cut(318, 50, 115, 327, 57, 121)]),
    ],
  },

  // ---- the basin below the dam ----
  {
    id: 'turbine-north',
    box: [355, 30, 183, 378, 49, 199],
    anchor: [367, 36, 191],
    stages: [
      stage(1, 600, 1, [scorch(0.3), erode(0.04)], { wave: 7 }),
      // The roof falls in.
      stage(2, 1800, 2, [cut(361, 40, 185, 374, 49, 197), cut(374, 33, 186, 377, 39, 193), rubble(367, 191, 3, 2)], { wave: 11 }),
      // Caved in: stubs of wall around a burning heap, the first penstock burst.
      stage(4, 4500, 3, [cut(356, 35, 183, 377, 49, 199), cut(350, 36, 190, 356, 49, 192), rubble(364, 188, 3, 2), rubble(372, 196, 3, 2), crater(381, 190, 2)]),
    ],
  },
  {
    id: 'turbine-south',
    box: [355, 30, 200, 378, 49, 218],
    anchor: [366, 36, 207],
    stages: [
      stage(2, 600, 1, [scorch(0.3), erode(0.04)], { wave: 9 }),
      stage(3, 1800, 2, [cut(360, 41, 202, 372, 49, 212), cut(350, 36, 199, 355, 49, 201), rubble(366, 206, 3, 2)]),
      stage(5, 4500, 3, [cut(356, 34, 200, 377, 49, 217), cut(349, 36, 208, 356, 49, 210), rubble(363, 204, 3, 2), rubble(370, 212, 3, 2), crater(381, 208, 3)]),
    ],
  },
  {
    id: 'silos',
    box: [356, 31, 131, 375, 56, 143],
    anchor: [366, 36, 138],
    stages: [
      stage(1, 500, 1, [scorch(0.3), erode(0.06)], { wave: 8 }),
      // The tall silo is decapitated, the short one split.
      stage(2, 1500, 2, [cut(365, 43, 130, 375, 56, 142), cut(356, 38, 138, 363, 46, 143), rubble(374, 143, 2, 2)]),
      stage(4, 3500, 3, [topple('north'), crater(365, 140, 3), rubble(362, 143, 2, 1)], { lost: false }),
    ],
  },
  {
    id: 'switchyard',
    box: [355, 31, 101, 381, 44, 130],
    anchor: [368, 34, 118],
    stages: [
      stage(1, 500, 1, [scorch(0.35), erode(0.02), crater(373, 116, 2)], { wave: 5 }),
      // A transformer explodes and the north gantry drops its beams.
      stage(2, 1600, 2, [cut(364, 31, 108, 370, 38, 114), cut(359, 38, 103, 378, 44, 117), crater(367, 111, 3), rubble(372, 113, 2, 1)], { wave: 10 }),
      stage(4, 4000, 3, [cut(355, 32, 101, 381, 46, 130), rubble(367, 121, 4, 2), rubble(361, 128, 3, 2), crater(363, 106, 3), crater(377, 125, 2)]),
    ],
  },

  // ---- pylons ----
  {
    id: 'pylon-north',
    box: [362, 45, 85, 370, 84, 101],
    anchor: [366, 49, 93],
    stages: [
      stage(1, 400, 1, [scorch(0.4), erode(0.07)], { wave: 6 }),
      stage(2, 1000, 1, [cut(362, 73, 85, 370, 84, 101)]),
      // Down into the switchyard.
      stage(3, 2200, 2, [topple('south'), crater(366, 96, 2)]),
    ],
  },
  {
    id: 'pylon-south',
    box: [362, 44, 219, 370, 83, 235],
    anchor: [366, 48, 227],
    stages: [
      stage(1, 400, 1, [scorch(0.4), erode(0.07)], { wave: 9 }),
      stage(3, 1200, 1, [cut(362, 72, 219, 370, 83, 235)]),
      // Onto the roof of the turbine hall.
      stage(4, 2500, 2, [topple('north'), crater(366, 224, 2)]),
    ],
  },
  {
    id: 'pylon-plateau',
    box: [314, 46, 216, 322, 77, 232],
    anchor: [318, 49, 224],
    stages: [
      stage(2, 400, 1, [scorch(0.4), erode(0.07), crater(311, 229, 2)], { wave: 10 }),
      stage(4, 1200, 1, [cut(314, 66, 216, 322, 77, 232)]),
      stage(6, 2500, 2, [topple('north'), crater(318, 227, 2)], { lost: false }),
    ],
  },

  // ---- the plateau and the roads up to it ----
  {
    id: 'keeper-house',
    box: [293, 46, 193, 309, 60, 209],
    anchor: [301, 50, 203],
    stages: [
      stage(2, 400, 1, [scorch(0.3), erode(0.12), crater(292, 197, 2)], { wave: 11 }),
      // Roof and upper floor gone.
      stage(3, 1200, 2, [cut(295, 53, 198, 308, 61, 208), cut(295, 49, 198, 299, 53, 201), rubble(302, 203, 3, 1)]),
      stage(6, 3000, 3, [cut(293, 49, 193, 309, 61, 209), rubble(299, 205, 3, 2), rubble(305, 201, 2, 1)], { lost: false }),
    ],
  },
  {
    id: 'serpentine-north',
    box: [322, 32, 17, 387, 62, 84],
    anchor: [350, 39, 30],
    stages: [
      stage(1, 700, 1, [scorch(0.1), erode(0.1), crater(352, 29, 2), crater(377, 56, 2), crater(331, 64, 2)], { wave: 6 }),
      // Rockfall from the cliff onto the shoulder of the upper leg.
      stage(3, 2500, 1, [scorch(0.08), rubble(349, 27, 4, 3), rubble(356, 28, 3, 2), rubble(342, 28, 2, 2), crater(353, 50, 2)]),
      // A second slide along the lower leg, and the exit bunker loses its roof.
      stage(5, 6000, 2, [rubble(377, 40, 3, 3), rubble(377, 46, 3, 2), rubble(376, 34, 2, 2), erode(0.15), cut(262, 49, 28, 275, 54, 36)], { lost: false }),
    ],
  },
  {
    id: 'serpentine-south',
    box: [322, 32, 236, 387, 62, 303],
    anchor: [350, 39, 290],
    stages: [
      stage(1, 700, 1, [scorch(0.1), erode(0.1), crater(352, 291, 2), crater(377, 264, 2), crater(331, 256, 2)], { wave: 8 }),
      stage(4, 2500, 1, [scorch(0.08), rubble(349, 293, 4, 3), rubble(356, 292, 3, 2), rubble(342, 292, 2, 2), crater(353, 270, 2)]),
      stage(6, 6000, 2, [rubble(377, 280, 3, 3), rubble(377, 274, 3, 2), rubble(376, 286, 2, 2), erode(0.15), cut(262, 48, 283, 275, 53, 292)], { lost: false }),
    ],
  },
];

export default { sector: 'staustufe', line: 4, pieces };
