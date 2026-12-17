// Staged war damage for brueckenau (line 3, the players' river town). Schema: ./index.js
//
// Voxel coordinates are those of shared/world/longwatch/sectors/brueckenau.js as
// generated. `front` counts the waves fought at Brückenau: something new breaks
// in each of the first seven, `wave` lets distant shelling start earlier, and a
// lost line finishes everything. Cuts leave 2-4 m stumps; bridge bites leave at
// least 13 m of deck; rubble stays clear of lanes, post, pads and deploy points.

const piece = (id, box, anchor, stages) => ({ id, box, anchor, stages: stages.map(([at, fire, ops]) => ({ at, fire, ops })) });
const cut = (x0, y0, z0, x1, y1, z1) => ['cut', [x0, y0, z0, x1, y1, z1]];
const t = (front, damage, more) => ({ front, damage, ...more });
const end = (front, damage, more) => ({ front, damage, lost: true, ...more });

/** One of the three bridges: railings first, then bites out of alternating deck edges. */
function bridge(id, z0, fronts, wave, extra) {
  const z1 = z0 + 15, [a, b, c] = fronts;
  return piece(id, [506, 27, z0 - 1, 541, 37, z1 + 1], [521, 31, z0], [
    [t(a, 500, { wave }), 1, [
      cut(513, 31, z0, 519, 31, z0),
      cut(526, 31, z1, 533, 31, z1),
      ['scorch', 0.1],
    ]],
    [t(b, 1500), 2, [
      cut(516, 27, z0, 522, 32, z0 + 1),
      cut(528, 31, z0, 536, 31, z0),
      cut(512, 31, z1, 518, 31, z1),
      ['scorch', 0.18], ...extra,
    ]],
    [end(c, 3500), 3, [
      cut(510, 31, z0, 537, 37, z0),
      cut(510, 31, z1, 537, 37, z1),
      cut(513, 27, z0, 523, 32, z0 + 1),
      cut(526, 27, z1 - 2, 534, 32, z1),
      ['scorch', 0.3],
    ]],
  ]);
}

export default {
  sector: 'brueckenau',
  line: 3,
  pieces: [
    // The landmark. Cross first, then the spire and two bites out of the shaft,
    // and finally the whole tower goes down northward over the houses below it.
    piece('church-tower', [419, 41, 94, 428, 88, 103], [423, 42, 98], [
      [t(2, 900, { wave: 7 }), 1, [
        cut(423, 80, 97, 424, 88, 100),
        cut(428, 62, 96, 428, 67, 101),
        cut(421, 63, 103, 426, 67, 103),
        ['erode', 0.03], ['scorch', 0.18],
      ]],
      [t(3, 2600), 2, [
        cut(419, 70, 94, 428, 88, 103),
        cut(419, 56, 94, 423, 69, 98),
        cut(424, 50, 100, 428, 69, 103),
        ['erode', 0.06], ['scorch', 0.35],
        ['rubble', 415, 107, 3, 2], ['rubble', 431, 109, 3, 2],
      ]],
      [end(5, 6000), 3, [
        ['topple', 'north'],
        ['rubble', 424, 98, 5, 3], ['rubble', 424, 84, 5, 2], ['rubble', 423, 72, 4, 2],
        ['scorch', 0.6],
      ]],
    ]),

    piece('church-nave', [429, 38, 91, 459, 56, 107], [441, 41, 99], [
      [t(1, 700, { wave: 6 }), 1, [
        cut(434, 48, 94, 440, 55, 99),
        cut(445, 48, 100, 449, 55, 104),
        cut(433, 41, 105, 436, 45, 105),
        ['erode', 0.05], ['scorch', 0.2],
      ]],
      [t(4, 2000), 2, [
        cut(429, 47, 91, 459, 56, 107),
        cut(428, 47, 91, 428, 56, 93),
        cut(428, 47, 104, 428, 56, 107),
        cut(439, 40, 93, 447, 46, 93),
        cut(454, 41, 94, 458, 46, 100),
        ['erode', 0.08], ['scorch', 0.4],
        ['rubble', 446, 99, 4, 2], ['rubble', 434, 101, 3, 2],
      ]],
      [end(6, 4500), 3, [
        cut(429, 42, 91, 459, 56, 107),
        cut(428, 42, 91, 428, 56, 93),
        cut(428, 42, 104, 428, 56, 107),
        ['erode', 0.25], ['scorch', 0.6],
        ['rubble', 437, 99, 5, 3], ['rubble', 450, 99, 4, 2], ['crater', 445, 112, 3],
      ]],
    ]),

    // Town hall with its clock turret, and the half-timbered house behind it.
    piece('rathaus', [443, 33, 114, 462, 70, 151], [453, 37, 139], [
      [t(2, 700, { wave: 9 }), 1, [
        cut(451, 61, 137, 455, 69, 141),
        cut(456, 48, 143, 463, 56, 150),
        cut(448, 47, 116, 454, 50, 120),
        ['erode', 0.04], ['scorch', 0.2],
      ]],
      [t(4, 2200), 2, [
        cut(443, 44, 114, 462, 70, 151),
        cut(449, 36, 148, 458, 43, 150),
        cut(461, 37, 133, 462, 43, 141),
        ['erode', 0.07], ['scorch', 0.4],
        ['rubble', 452, 139, 5, 2], ['rubble', 453, 119, 3, 2],
      ]],
      [end(7, 5000), 3, [
        cut(443, 38, 114, 462, 70, 151),
        ['erode', 0.28], ['scorch', 0.6],
        ['rubble', 452, 139, 6, 3], ['rubble', 453, 120, 4, 2], ['crater', 441, 146, 2],
      ]],
    ]),

    // The inn "Zum Anker": the rifle terrace over the square.
    piece('inn', [445, 33, 170, 461, 42, 184], [453, 36, 177], [
      [t(1, 500), 1, [
        cut(451, 39, 170, 461, 41, 172),
        cut(459, 36, 178, 461, 38, 182),
        ['erode', 0.08], ['scorch', 0.25],
      ]],
      [t(3, 1600), 2, [
        cut(445, 36, 170, 461, 42, 176),
        cut(456, 35, 170, 461, 42, 184),
        ['erode', 0.08], ['scorch', 0.45],
        ['rubble', 456, 176, 3, 2],
      ]],
      [end(6, 3800), 3, [
        cut(445, 34, 170, 461, 42, 184),
        ['erode', 0.3], ['scorch', 0.7],
        ['rubble', 453, 178, 5, 3],
      ]],
    ]),

    // Market stalls on both sides of the bridge road, and the fountain.
    piece('market', [479, 32, 127, 498, 41, 192], [486, 33, 140], [
      [t(1, 350, { wave: 5 }), 1, [
        cut(482, 34, 144, 485, 37, 146),
        cut(482, 34, 188, 485, 37, 190),
        ['scorch', 0.35], ['crater', 490, 130, 2],
      ]],
      [t(2, 1100), 2, [
        cut(482, 34, 133, 485, 37, 135),
        cut(489, 34, 138, 492, 37, 140),
        cut(491, 34, 187, 494, 37, 189),
        ['erode', 0.15], ['scorch', 0.6],
        ['crater', 490, 147, 3],
      ]],
      [end(4, 2600), 3, [
        cut(481, 32, 132, 495, 41, 147),
        cut(481, 32, 186, 495, 41, 191),
        cut(483, 34, 178, 491, 40, 186),
        ['scorch', 0.8],
        ['crater', 486, 139, 3], ['crater', 491, 178, 3],
        ['rubble', 487, 145, 2, 1], ['rubble', 488, 188, 2, 1],
      ]],
    ]),

    // North gate tower: ends up lying in the river. The stump below y 34 stays.
    piece('gate-north', [500, 34, 143, 508, 44, 151], [504, 34, 147], [
      [t(2, 600), 1, [
        cut(500, 42, 143, 504, 44, 146),
        ['erode', 0.06], ['scorch', 0.25],
      ]],
      [t(3, 1800), 2, [
        cut(500, 43, 143, 508, 44, 151),
        cut(506, 36, 144, 508, 41, 149),
        cut(500, 37, 147, 502, 41, 151),
        ['erode', 0.06], ['scorch', 0.5],
        ['rubble', 497, 146, 2, 2],
      ]],
      [end(5, 4200), 3, [
        ['topple', 'east'],
        ['rubble', 504, 147, 4, 2], ['scorch', 0.7],
      ]],
    ]),

    // South gate tower and the arch over the bridge road: the span is blown out
    // whole, so nothing is left to drop onto the centre lane.
    piece('gate-south', [499, 31, 152, 509, 45, 180], [504, 37, 175], [
      [t(1, 600), 1, [
        cut(502, 43, 152, 506, 44, 161),
        cut(500, 42, 176, 508, 44, 179),
        ['erode', 0.04], ['scorch', 0.25],
      ]],
      [t(4, 1900), 2, [
        cut(502, 31, 152, 506, 45, 165),
        cut(506, 37, 172, 508, 44, 179),
        ['erode', 0.06], ['scorch', 0.45],
      ]],
      [end(7, 4400), 3, [
        cut(502, 31, 152, 506, 45, 170),
        cut(499, 36, 171, 509, 45, 180),
        ['erode', 0.18], ['scorch', 0.7],
        ['rubble', 504, 175, 3, 3],
      ]],
    ]),

    bridge('bridge-north', 57, [2, 4, 6], 6, []),
    bridge('bridge-center', 153, [1, 3, 5], 5, []),
    bridge('bridge-south', 249, [3, 5, 7], 7, []),

    // Granary and the northern quay row: the firing line over the river loses the
    // warehouse first, then roofs, facades and floors house by house.
    piece('quay-north', [480, 32, 27, 507, 58, 127], [489, 38, 40], [
      [t(1, 600, { wave: 4 }), 1, [
        cut(484, 48, 30, 494, 57, 38),
        cut(496, 39, 41, 497, 45, 46),
        cut(487, 44, 86, 493, 50, 92),
        cut(487, 45, 118, 492, 51, 123),
        cut(495, 35, 117, 497, 42, 123),
        ['erode', 0.04], ['scorch', 0.18],
      ]],
      [t(2, 1900), 2, [
        cut(480, 43, 27, 500, 58, 49),
        cut(494, 33, 40, 498, 42, 48),
        cut(499, 34, 48, 507, 41, 55),
        cut(481, 43, 83, 498, 52, 98),
        cut(481, 44, 113, 498, 52, 127),
        cut(493, 35, 99, 498, 42, 111),
        cut(495, 35, 85, 498, 43, 94),
        cut(499, 34, 74, 507, 41, 81),
        ['erode', 0.07], ['scorch', 0.35],
        ['rubble', 489, 40, 5, 3], ['rubble', 490, 105, 4, 2], ['rubble', 491, 89, 3, 2],
      ]],
      [end(4, 4600), 3, [
        cut(480, 35, 27, 507, 58, 55),
        cut(481, 35, 83, 498, 52, 127),
        ['erode', 0.26], ['scorch', 0.6],
        ['rubble', 489, 37, 7, 3], ['rubble', 490, 90, 5, 3], ['rubble', 490, 120, 5, 3], ['rubble', 503, 78, 2, 1],
        ['crater', 504, 40, 2],
      ]],
    ]),

    piece('quay-south', [481, 32, 192, 507, 52, 248], [490, 36, 214], [
      [t(2, 600), 1, [
        cut(486, 44, 195, 492, 51, 200),
        cut(486, 40, 227, 492, 45, 232),
        cut(494, 35, 226, 498, 40, 233),
        ['erode', 0.05], ['scorch', 0.2],
      ]],
      [t(4, 1800), 2, [
        cut(481, 43, 192, 498, 52, 206),
        cut(490, 34, 207, 498, 40, 221),
        cut(481, 39, 222, 498, 45, 236),
        cut(499, 34, 240, 507, 41, 247),
        ['erode', 0.07], ['scorch', 0.4],
        ['rubble', 490, 214, 4, 2],
      ]],
      [end(6, 4200), 3, [
        cut(481, 35, 192, 498, 52, 236),
        ['erode', 0.28], ['scorch', 0.65],
        ['rubble', 489, 199, 5, 3], ['rubble', 490, 229, 4, 3], ['rubble', 503, 243, 2, 1],
      ]],
    ]),

    // Brewery, silos and the 31 m stack, which is shortened twice and then gone.
    piece('brewery', [455, 32, 265, 507, 63, 291], [500, 38, 287], [
      [t(2, 600), 1, [
        cut(482, 41, 273, 491, 48, 281),
        cut(497, 55, 284, 503, 63, 290),
        ['erode', 0.04], ['scorch', 0.2],
      ]],
      [t(3, 1800), 2, [
        cut(477, 39, 268, 498, 49, 286),
        cut(497, 44, 284, 503, 63, 290),
        cut(455, 41, 279, 465, 52, 291),
        cut(499, 34, 266, 507, 41, 273),
        ['erode', 0.06], ['scorch', 0.45],
        ['rubble', 487, 277, 4, 2], ['rubble', 505, 290, 2, 2],
      ]],
      [end(5, 4000), 3, [
        cut(455, 35, 265, 507, 63, 291),
        ['erode', 0.28], ['scorch', 0.7],
        ['rubble', 487, 277, 6, 3], ['rubble', 466, 285, 4, 2], ['rubble', 499, 286, 3, 3],
      ]],
    ]),

    // East bank: the water tower the Choir walks past. Ends lying toward the river.
    piece('water-tower', [545, 34, 199, 558, 54, 212], [551, 34, 205], [
      [t(1, 400, { wave: 3 }), 1, [
        cut(548, 44, 206, 555, 48, 211),
        ['scorch', 0.2], ['crater', 543, 216, 2],
      ]],
      [t(2, 1200, { wave: 6 }), 2, [
        cut(545, 50, 199, 558, 54, 212),
        cut(545, 44, 199, 550, 49, 203),
        ['erode', 0.12], ['scorch', 0.4],
        ['rubble', 556, 215, 3, 2], ['crater', 546, 226, 3],
      ]],
      [end(3, 2600), 3, [
        ['topple', 'west'],
        ['rubble', 551, 205, 4, 2], ['rubble', 553, 227, 4, 2],
        ['scorch', 0.6],
      ]],
    ]),

    // Houses between the church and the north edge, both sides of the Kirchberg.
    piece('north-quarter', [393, 36, 27, 458, 58, 84], [448, 39, 51], [
      [t(2, 900), 1, [
        cut(445, 47, 48, 451, 53, 53),
        cut(402, 43, 62, 408, 50, 67),
        cut(420, 39, 53, 426, 44, 53),
        ['erode', 0.04], ['scorch', 0.12],
      ]],
      [t(4, 2600), 2, [
        cut(440, 45, 44, 456, 58, 57),
        cut(416, 45, 42, 431, 58, 55),
        cut(415, 41, 27, 430, 52, 40),
        cut(439, 41, 29, 454, 50, 42),
        cut(453, 37, 61, 456, 42, 70),
        ['erode', 0.07], ['scorch', 0.28],
        ['rubble', 433, 57, 2, 2], ['rubble', 457, 55, 2, 1],
      ]],
      [end(6, 5500), 3, [
        cut(394, 38, 27, 409, 58, 40),
        cut(415, 37, 27, 431, 58, 41),
        cut(397, 37, 42, 411, 58, 55),
        cut(416, 37, 42, 431, 58, 57),
        cut(398, 38, 58, 411, 58, 71),
        cut(439, 37, 29, 454, 58, 42),
        cut(440, 37, 44, 456, 58, 57),
        cut(441, 38, 59, 456, 58, 72),
        ['erode', 0.2], ['scorch', 0.45],
        ['rubble', 448, 51, 5, 3], ['rubble', 404, 49, 4, 2], ['rubble', 422, 35, 4, 2], ['rubble', 404, 65, 3, 2],
      ]],
    ]),

    // Houses south of the inn, the west edge and the timber watchtower on the Schanze.
    piece('south-quarter', [393, 36, 186, 461, 58, 290], [451, 38, 211], [
      [t(3, 900), 1, [
        cut(448, 46, 207, 455, 53, 213),
        cut(447, 37, 192, 453, 42, 197),
        cut(456, 37, 254, 458, 45, 260),
        cut(412, 51, 245, 421, 58, 250),
        ['erode', 0.04], ['scorch', 0.12],
      ]],
      [t(5, 2600), 2, [
        cut(443, 44, 203, 461, 58, 217),
        cut(442, 41, 234, 461, 58, 247),
        cut(454, 38, 250, 460, 58, 264),
        cut(394, 40, 204, 409, 58, 217),
        cut(411, 44, 244, 422, 58, 255),
        ['erode', 0.07], ['scorch', 0.28],
        ['rubble', 417, 258, 3, 2], ['crater', 425, 268, 3],
      ]],
      [end(7, 5500), 3, [
        cut(444, 35, 188, 460, 58, 201),
        cut(443, 36, 203, 461, 58, 217),
        cut(442, 37, 234, 461, 58, 247),
        cut(442, 37, 250, 460, 58, 264),
        cut(441, 37, 266, 454, 58, 279),
        cut(394, 36, 204, 409, 58, 217),
        cut(394, 38, 271, 409, 58, 285),
        cut(416, 37, 275, 433, 58, 288),
        cut(411, 39, 244, 422, 58, 255),
        ['erode', 0.2], ['scorch', 0.45],
        ['rubble', 452, 211, 5, 3], ['rubble', 451, 258, 5, 3], ['rubble', 401, 211, 4, 2], ['rubble', 417, 250, 4, 3], ['crater', 436, 289, 2],
      ]],
    ]),

    // The three houses behind the deploy points, the last ones with a roof.
    piece('west-houses', [393, 35, 118, 410, 50, 182], [402, 38, 141], [
      [t(3, 700, { wave: 9 }), 1, [
        cut(399, 40, 138, 404, 47, 142),
        cut(397, 41, 171, 402, 48, 175),
        ['erode', 0.05], ['scorch', 0.15],
      ]],
      [t(5, 2000), 2, [
        cut(394, 39, 120, 409, 50, 132),
        cut(394, 41, 134, 409, 50, 147),
        cut(403, 36, 168, 407, 42, 180),
        ['erode', 0.08], ['scorch', 0.3],
        ['rubble', 410, 141, 2, 2],
      ]],
      [end(7, 4200), 3, [
        cut(394, 38, 120, 409, 50, 132),
        cut(394, 37, 134, 409, 50, 147),
        cut(393, 37, 167, 408, 50, 180),
        ['erode', 0.22], ['scorch', 0.5],
        ['rubble', 402, 141, 4, 2], ['rubble', 401, 174, 4, 2], ['rubble', 402, 126, 3, 2],
      ]],
    ]),

    // The farmsteads on the Choir's bank, shelled long before the town is.
    piece('east-farms', [541, 33, 110, 562, 46, 196], [553, 34, 134], [
      [t(1, 400, { wave: 2 }), 1, [
        cut(549, 37, 132, 554, 42, 136),
        ['erode', 0.08], ['scorch', 0.3],
        ['crater', 543, 127, 2],
      ]],
      [t(2, 1200, { wave: 5 }), 2, [
        cut(545, 35, 128, 560, 46, 141),
        ['erode', 0.18], ['scorch', 0.5],
        ['crater', 545, 192, 3], ['crater', 557, 110, 2],
      ]],
      [end(3, 2600, { wave: 8 }), 3, [
        cut(544, 33, 113, 561, 46, 142),
        cut(544, 34, 180, 561, 46, 195),
        ['erode', 0.3], ['scorch', 0.8],
        ['rubble', 553, 121, 4, 2], ['rubble', 553, 187, 4, 2],
      ]],
    ]),
  ],
};
