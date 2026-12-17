// Staged war damage for dornfeld (line 1, farmland). Schema: ./index.js
// While the line holds, `front` is the wave number, so the stages below are spread over all twelve
// waves. `lost` ruins most of the sector at once (and topples the silo); `wave` keeps it decaying
// after the line has fallen. Craters and heaps keep clear of lanes, pads, deploys, post and spawns.
// Anchors sit low, so fire and smoke still have something to stand on after a topple.
// No erode in boxes that contain roads: the road surface is BAILEY_GRAVEL, which the collapse
// system reads as structure, and eroding it digs steps into the lanes (scorch burns the leaves).
const stage = (at, fire, ops) => ({ at, fire, ops });

export default {
  sector: 'dornfeld',
  line: 1,
  pieces: [
    // --- the farmstead on the south rise
    {
      // The landmark of the line. Beacon first, then the dome, then it goes over west across the
      // yard and leaves a concrete stump (the box starts 3 m up).
      id: 'silo',
      box: [780, 41, 234, 792, 68, 246],
      anchor: [786, 41, 240],
      stages: [
        stage({ front: 2, wave: 4, damage: 500 }, 1, [
          ['cut', [784, 63, 238, 788, 68, 242]],
          ['cut', [789, 48, 238, 791, 53, 241]],
          ['scorch', 0.2],
          ['crater', 795, 236, 2.5],
        ]),
        stage({ front: 5, wave: 7, damage: 2200 }, 2, [
          ['cut', [781, 57, 235, 791, 68, 245]],
          ['cut', [788, 50, 235, 791, 56, 245]],
          ['cut', [781, 43, 236, 783, 49, 239]],
          ['scorch', 0.45],
          ['rubble', 793, 245, 2.5, 2],
          ['crater', 776, 247, 3],
        ]),
        stage({ front: 9, wave: 11, lost: true, damage: 5000 }, 3, [
          ['topple', 'west'],
          ['rubble', 786, 240, 3, 2],
          ['rubble', 777, 243, 3, 2],
          ['rubble', 768, 243, 4, 2],
          ['crater', 761, 246, 3.5],
        ]),
      ],
    },
    {
      id: 'steel-silo',
      box: [789, 40, 249, 797, 54, 257],
      anchor: [793, 40, 253],
      stages: [
        stage({ front: 3, wave: 5, damage: 500 }, 1, [
          ['cut', [793, 50, 252, 797, 54, 257]],
          ['cut', [789, 43, 251, 791, 46, 254]],
          ['scorch', 0.3],
        ]),
        stage({ front: 6, wave: 8, lost: true, damage: 1800 }, 2, [
          ['cut', [789, 46, 249, 797, 54, 257]],
          ['cut', [794, 41, 251, 797, 45, 255]],
          ['scorch', 0.55],
          ['rubble', 794, 260, 2.5, 1],
        ]),
        stage({ front: 10, wave: 10, damage: 4000 }, 1, [
          ['topple', 'south'],
          ['rubble', 793, 253, 2.5, 2],
          ['rubble', 792, 263, 3, 2],
          ['scorch', 0.8],
        ]),
      ],
    },
    {
      // Burns out: roof holed, then roof and upper floor gone, at last low walls round a lone chimney.
      id: 'farmhouse',
      box: [750, 36, 261, 768, 56, 273], // the chimney stays out of erode and scorch
      anchor: [759, 39, 268],
      stages: [
        stage({ front: 1, wave: 3, damage: 450 }, 1, [
          ['cut', [756, 49, 264, 762, 52, 270]],
          ['cut', [765, 43, 265, 767, 47, 269]],
          ['scorch', 0.3],
        ]),
        stage({ front: 4, wave: 6, lost: true, damage: 1800 }, 3, [
          ['cut', [750, 45, 261, 768, 56, 273]],
          ['cut', [755, 42, 261, 768, 44, 270]],
          ['cut', [750, 42, 266, 752, 44, 270]],
          ['cut', [752, 52, 273, 755, 56, 276]],
          ['erode', 0.12],
          ['scorch', 0.6],
          ['rubble', 760, 268, 3, 2],
          ['rubble', 769, 261, 2.5, 1],
        ]),
        stage({ front: 8, wave: 10, damage: 4500 }, 2, [
          ['cut', [750, 39, 261, 768, 56, 272]],
          ['cut', [756, 39, 273, 768, 56, 273]],
          ['cut', [752, 47, 273, 755, 56, 276]],
          ['rubble', 757, 270, 3, 2],
          ['rubble', 763, 266, 3, 2],
          ['scorch', 0.85],
        ]),
      ],
    },
    {
      // Collapses in two goes: roof and east gable first, then the timber walls down to the plinth.
      id: 'barn',
      box: [750, 35, 227, 772, 51, 241],
      anchor: [761, 39, 234],
      stages: [
        stage({ front: 2, wave: 4, damage: 450 }, 1, [
          ['cut', [757, 48, 231, 764, 51, 237]],
          ['cut', [751, 43, 232, 753, 46, 235]],
          ['scorch', 0.25],
        ]),
        stage({ front: 4, wave: 6, lost: true, damage: 1800 }, 3, [
          ['cut', [750, 48, 227, 772, 51, 241]],
          ['cut', [764, 41, 227, 772, 48, 241]],
          ['cut', [750, 45, 227, 757, 48, 232]],
          ['erode', 0.15],
          ['scorch', 0.55],
          ['rubble', 767, 236, 3, 2],
          ['rubble', 773, 231, 2.5, 1],
        ]),
        stage({ front: 7, wave: 7, damage: 4200 }, 2, [
          ['cut', [750, 39, 227, 772, 51, 241]],
          ['cut', [750, 37, 221, 763, 40, 223]],
          ['rubble', 756, 234, 3.5, 2],
          ['rubble', 765, 232, 3.5, 2],
          ['rubble', 757, 223, 2.5, 1],
          ['scorch', 0.85],
        ]),
      ],
    },
    {
      id: 'hay-mow',
      box: [773, 37, 247, 787, 43, 276],
      anchor: [780, 38, 269],
      stages: [
        stage({ front: 1, wave: 2, damage: 200 }, 2, [
          ['cut', [778, 40, 266, 783, 42, 272]],
          ['scorch', 0.35],
        ]),
        stage({ front: 3, wave: 5, damage: 900 }, 3, [
          ['cut', [774, 39, 263, 786, 42, 275]],
          ['cut', [775, 38, 249, 782, 41, 253]],
          ['scorch', 0.7],
        ]),
        stage({ front: 5, wave: 7, lost: true, damage: 2200 }, 1, [
          ['cut', [774, 38, 263, 786, 42, 275]],
          ['scorch', 0.95],
          ['crater', 781, 270, 3],
          ['crater', 778, 253, 2.5],
        ]),
      ],
    },
    {
      // Twenty apple trees: leaves burn off, then the crowns, then only stumps in black soil.
      id: 'orchard-south',
      box: [724, 33, 248, 750, 48, 288],
      anchor: [738, 37, 266],
      stages: [
        stage({ front: 3, wave: 4, lost: true, damage: 700 }, 2, [
          ['erode', 0.3],
          ['scorch', 0.25],
          ['crater', 739, 269, 3],
        ]),
        stage({ front: 6, wave: 5, damage: 2500 }, 3, [
          ['cut', [724, 38, 250, 732, 48, 274]],
          ['cut', [733, 40, 250, 751, 48, 274]],
          ['cut', [731, 39, 275, 751, 48, 288]],
          ['scorch', 0.6],
          ['crater', 746, 257, 3],
          ['crater', 732, 281, 2.5],
        ]),
        stage({ front: 9, wave: 11, damage: 5500 }, 1, [
          ['cut', [724, 36, 250, 732, 48, 274]],
          ['cut', [733, 38, 250, 751, 48, 274]],
          ['cut', [731, 37, 275, 751, 48, 288]],
          ['scorch', 0.8],
          ['crater', 735, 262, 3.5],
          ['crater', 745, 276, 3],
        ]),
      ],
    },

    // --- the chapel at the crossroads and the hills north of it
    {
      id: 'chapel-nave',
      box: [783, 34, 129, 795, 48, 143],
      anchor: [788, 37, 136],
      stages: [
        stage({ front: 2, wave: 4, damage: 500 }, 1, [
          ['cut', [784, 43, 134, 788, 48, 138]],
          ['scorch', 0.25],
          ['crater', 786, 147, 2.5],
        ]),
        stage({ front: 5, wave: 7, lost: true, damage: 2000 }, 2, [
          ['cut', [783, 41, 129, 795, 48, 143]],
          ['cut', [786, 36, 140, 791, 41, 143]],
          ['cut', [778, 45, 120, 791, 56, 131]], // the linden loses its crown
          ['erode', 0.15],
          ['scorch', 0.55],
          ['rubble', 790, 136, 2.5, 2],
        ]),
        stage({ front: 8, wave: 10, damage: 4500 }, 2, [
          ['cut', [783, 37, 129, 795, 48, 143]],
          ['cut', [779, 40, 120, 791, 56, 132]],
          ['rubble', 787, 136, 3, 2],
          ['rubble', 792, 140, 2, 1],
          ['scorch', 0.85],
        ]),
      ],
    },
    {
      // Second big moment: cross, spire, then the tower falls north over the churchyard orchard.
      id: 'chapel-tower',
      box: [776, 41, 132, 783, 61, 140],
      anchor: [780, 41, 136],
      stages: [
        stage({ front: 3, wave: 5, damage: 600 }, 1, [
          ['cut', [778, 57, 134, 782, 61, 138]],
          ['cut', [781, 46, 135, 783, 50, 137]],
          ['scorch', 0.2],
        ]),
        stage({ front: 6, wave: 8, lost: true, damage: 2400 }, 2, [
          ['cut', [776, 53, 132, 783, 61, 140]],
          ['cut', [780, 48, 136, 783, 53, 140]],
          ['erode', 0.08],
          ['scorch', 0.45],
          ['rubble', 780, 143, 2, 1],
        ]),
        stage({ front: 10, wave: 12, damage: 5000 }, 3, [
          ['topple', 'north'],
          ['rubble', 780, 136, 2.5, 2],
          ['rubble', 780, 128, 3, 2],
          ['rubble', 780, 120, 3, 2],
          ['scorch', 0.75],
        ]),
      ],
    },
    {
      id: 'orchard-chapel',
      box: [746, 33, 103, 785, 44, 124],
      anchor: [765, 36, 114],
      stages: [
        stage({ front: 4, wave: 6, lost: true, damage: 700 }, 2, [
          ['erode', 0.3],
          ['scorch', 0.25],
          ['crater', 777, 111, 2.5],
        ]),
        stage({ front: 7, wave: 7, damage: 2500 }, 3, [
          ['cut', [746, 37, 103, 785, 46, 124]],
          ['scorch', 0.6],
          ['crater', 754, 112, 3],
        ]),
        stage({ front: 10, wave: 12, damage: 5500 }, 1, [
          ['cut', [749, 35, 106, 785, 46, 124]],
          ['scorch', 0.8],
          ['crater', 766, 116, 3],
          ['crater', 780, 118, 2.5],
        ]),
      ],
    },
    {
      // Sails first, then the cap, then the whole tower goes over east down the hill.
      id: 'windmill',
      box: [755, 46, 71, 767, 64, 89],
      anchor: [760, 46, 80],
      stages: [
        stage({ front: 1, wave: 3, damage: 500 }, 1, [
          ['cut', [764, 56, 79, 767, 64, 84]],
          ['cut', [764, 53, 71, 767, 57, 78]],
          ['scorch', 0.2],
        ]),
        stage({ front: 3, wave: 5, lost: true, damage: 1800 }, 2, [
          ['cut', [764, 46, 71, 767, 64, 89]],
          ['cut', [755, 57, 75, 765, 64, 85]],
          ['cut', [760, 49, 81, 765, 55, 85]],
          ['erode', 0.08],
          ['scorch', 0.5],
          ['rubble', 768, 86, 2.5, 1],
        ]),
        stage({ front: 6, wave: 6, damage: 4000 }, 3, [
          ['topple', 'east'],
          ['rubble', 760, 80, 3, 2],
          ['rubble', 771, 80, 3.5, 2],
          ['crater', 776, 90, 3],
          ['scorch', 0.75],
        ]),
      ],
    },

    // --- the Landwehr: thorn hedge and hunting stands go first, then the bank itself is chewed up
    {
      id: 'landwehr-north',
      box: [810, 28, 86, 838, 44, 112],
      anchor: [826, 36, 100],
      stages: [
        stage({ front: 1, wave: 2, damage: 500 }, 1, [
          ['cut', [821, 41, 96, 828, 44, 103]],
          ['scorch', 0.35],
          ['crater', 831, 105, 2.5],
        ]),
        stage({ front: 4, wave: 6, lost: true, damage: 2000 }, 2, [
          ['cut', [812, 37, 96, 828, 44, 103]],
          ['scorch', 0.6],
          ['crater', 832, 94, 2.5],
          ['rubble', 827, 107, 2, 1],
        ]),
        stage({ front: 8, wave: 10, damage: 4500 }, 1, [
          ['cut', [812, 35, 96, 825, 44, 103]],
          ['scorch', 0.75],
          ['crater', 829, 93, 2.8],
          ['crater', 831, 101, 3],
        ]),
      ],
    },
    {
      id: 'landwehr-center',
      box: [820, 28, 114, 840, 42, 206],
      anchor: [830, 37, 186],
      stages: [
        stage({ front: 3, wave: 4, damage: 700 }, 1, [
          ['scorch', 0.25],
          ['crater', 833, 127, 2.5],
          ['crater', 834, 194, 2.5],
        ]),
        stage({ front: 6, wave: 8, lost: true, damage: 2400 }, 2, [
          ['scorch', 0.45],
          ['crater', 830, 139, 3],
          ['crater', 829, 182, 3],
          ['crater', 836, 119, 2.5],
          ['rubble', 826, 141, 2, 1],
        ]),
        stage({ front: 10, wave: 12, damage: 5500 }, 1, [
          ['scorch', 0.7],
          ['crater', 828, 123, 3.5],
          ['crater', 831, 200, 3],
          ['crater', 827, 189, 3],
        ]),
      ],
    },
    {
      id: 'landwehr-south',
      box: [812, 28, 208, 840, 45, 233],
      anchor: [830, 37, 218],
      stages: [
        stage({ front: 2, wave: 3, damage: 500 }, 1, [
          ['cut', [825, 42, 214, 832, 45, 221]],
          ['scorch', 0.35],
          ['crater', 835, 227, 2.5],
        ]),
        stage({ front: 5, wave: 7, lost: true, damage: 2000 }, 2, [
          ['cut', [816, 38, 214, 832, 45, 221]],
          ['scorch', 0.6],
          ['crater', 837, 212, 2.5],
          ['rubble', 833, 223, 2, 1],
        ]),
        stage({ front: 9, wave: 11, damage: 4500 }, 1, [
          ['cut', [816, 34, 214, 826, 45, 221]],
          ['scorch', 0.75],
          ['crater', 833, 216, 3],
          ['crater', 830, 227, 2.5],
        ]),
      ],
    },

    // --- the fields: no man's land in the east turns black first, the home fields follow
    {
      id: 'fields-east-north',
      box: [838, 27, 28, 882, 48, 159],
      anchor: [851, 33, 103],
      stages: [
        stage({ front: 1, wave: 2, damage: 1200 }, 1, [
          ['scorch', 0.2],
          ['crater', 851, 103, 3.5],
          ['crater', 864, 120, 3],
          ['crater', 846, 47, 3],
        ]),
        stage({ front: 3, wave: 4, lost: true, damage: 4000 }, 2, [
          // the haycocks
          ['cut', [836, 33, 81, 840, 37, 85]],
          ['cut', [841, 32, 95, 845, 36, 100]],
          ['cut', [839, 33, 104, 843, 37, 108]],
          ['cut', [836, 33, 110, 841, 38, 115]],
          ['cut', [856, 33, 111, 860, 36, 115]],
          // poplar crowns along the high road
          ['cut', [838, 39, 144, 857, 48, 150]],
          ['scorch', 0.4],
          ['crater', 875, 96, 3.5],
          ['crater', 856, 138, 3],
          ['crater', 870, 33, 3],
        ]),
        stage({ front: 7, wave: 8, damage: 9000 }, 2, [
          // hedgerows, pines and dead trees down to stumps
          ['cut', [838, 35, 28, 882, 48, 159]],
          ['scorch', 0.7],
          ['crater', 846, 88, 4],
          ['crater', 872, 130, 3.5],
          ['crater', 858, 48, 3],
          ['crater', 848, 126, 3.5],
        ]),
      ],
    },
    {
      id: 'fields-east-south',
      box: [838, 27, 160, 882, 48, 292],
      anchor: [852, 34, 206],
      stages: [
        stage({ front: 2, wave: 3, damage: 1200 }, 1, [
          ['scorch', 0.2],
          ['crater', 862, 197, 3.5],
          ['crater', 853, 280, 3],
          ['crater', 870, 216, 3],
        ]),
        stage({ front: 5, wave: 6, lost: true, damage: 4000 }, 2, [
          ['cut', [844, 34, 173, 848, 38, 177]],
          ['cut', [837, 34, 183, 841, 38, 187]],
          ['cut', [852, 33, 187, 856, 37, 191]],
          ['cut', [855, 31, 202, 859, 35, 206]],
          ['cut', [842, 33, 263, 846, 37, 267]],
          ['cut', [849, 33, 270, 853, 36, 274]],
          ['cut', [838, 39, 170, 857, 48, 177]],
          ['scorch', 0.4],
          ['crater', 849, 232, 3],
          ['crater', 875, 186, 3.5],
          ['rubble', 854, 181, 2, 1],
        ]),
        stage({ front: 8, wave: 10, damage: 9000 }, 2, [
          ['cut', [838, 35, 160, 882, 48, 292]],
          ['scorch', 0.7],
          ['crater', 858, 224, 4],
          ['crater', 843, 199, 3.5],
          ['crater', 870, 283, 3],
          ['crater', 866, 181, 3],
        ]),
      ],
    },
    {
      // No erode here: the box reaches under the windmill.
      id: 'fields-west-north',
      box: [722, 30, 28, 837, 48, 102],
      anchor: [792, 33, 58],
      stages: [
        stage({ front: 4, wave: 5, lost: true, damage: 1500 }, 1, [
          ['scorch', 0.1],
          ['crater', 790, 63, 3],
          ['crater', 736, 72, 3],
          ['crater', 827, 40, 2.5],
        ]),
        stage({ front: 7, wave: 7, damage: 4500 }, 2, [
          ['cut', [784, 33, 41, 821, 40, 55]],
          ['cut', [722, 34, 46, 739, 42, 60]],
          ['cut', [740, 37, 46, 754, 42, 60]],
          ['scorch', 0.25],
          ['crater', 812, 49, 3],
          ['crater', 770, 45, 3.5],
          ['crater', 800, 68, 2.5],
          ['crater', 755, 97, 3],
        ]),
        stage({ front: 11, wave: 11, damage: 10000 }, 2, [
          ['cut', [722, 36, 28, 837, 48, 39]],
          ['cut', [722, 35, 101, 747, 43, 107]],
          ['scorch', 0.45],
          ['crater', 744, 50, 3.5],
          ['crater', 804, 58, 3],
          ['crater', 780, 96, 3.5],
          ['crater', 727, 93, 3],
          ['crater', 778, 58, 3],
        ]),
      ],
    },
    {
      id: 'fields-west-south',
      box: [722, 30, 176, 828, 46, 247],
      anchor: [737, 35, 215],
      stages: [
        stage({ front: 5, wave: 6, lost: true, damage: 1500 }, 1, [
          ['scorch', 0.1],
          ['crater', 781, 219, 3],
          ['crater', 737, 229, 3],
        ]),
        stage({ front: 9, wave: 10, damage: 4500 }, 2, [
          ['cut', [738, 34, 195, 743, 38, 199]],
          ['cut', [727, 34, 197, 736, 38, 202]],
          ['cut', [738, 36, 236, 743, 41, 240]],
          ['cut', [746, 38, 244, 750, 42, 249]],
          ['cut', [722, 35, 208, 750, 41, 223]],
          ['scorch', 0.25],
          ['crater', 787, 201, 2.5],
          ['crater', 746, 222, 3.5],
          ['crater', 728, 241, 3],
        ]),
        stage({ front: 12, wave: 12, damage: 10000 }, 2, [
          ['cut', [722, 36, 176, 752, 46, 232]],
          ['cut', [783, 38, 180, 796, 46, 215]],
          ['scorch', 0.45],
          ['crater', 737, 188, 3],
          ['crater', 776, 232, 3],
          ['crater', 757, 222, 3],
          ['crater', 733, 214, 4],
        ]),
      ],
    },
    {
      // Poplars and the village sign on the high road out of Dornfeld.
      id: 'high-road',
      box: [722, 33, 139, 752, 48, 176],
      anchor: [737, 36, 149],
      stages: [
        stage({ front: 2, wave: 3, lost: true, damage: 600 }, 1, [
          ['cut', [741, 35, 167, 745, 38, 169]],
          ['erode', 0.25],
          ['scorch', 0.2],
        ]),
        stage({ front: 4, wave: 4, damage: 2200 }, 2, [
          ['cut', [722, 39, 139, 752, 48, 176]],
          ['scorch', 0.4],
          ['crater', 731, 143, 2.5],
        ]),
        stage({ front: 10, wave: 12, damage: 5000 }, 1, [
          ['cut', [722, 35, 139, 752, 48, 176]],
          ['scorch', 0.6],
          ['crater', 735, 178, 2.5],
          ['crater', 746, 141, 2],
        ]),
      ],
    },
  ],
};
