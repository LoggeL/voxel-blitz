// Staged war damage for forge. Schema: ./index.js
//
// The Choir's side: the skyline breaks from the outside in. Belfries, gantries
// and landing fields go first, the coal works, cooling towers and smelters in
// the middle waves, the organ one pipe group after the other, and the gate and
// the great pipe in wave 12. Damage thresholds sit low enough that a few shells
// scar a piece, an airstrike ruins it and an orbital lance (4000) levels most.
// Coordinates follow shared/world/longwatch/sectors/forge.js. The ops never
// remove MOLTEN themselves: a pipe's glowing core only comes down once the
// plinth under it is cut away (see `footing`), and the collapse system drops it.

const at = (wave, damage) => ({ wave, damage });
const cut = (x0, y0, z0, x1, y1, z1) => ['cut', [x0, y0, z0, x1, y1, z1]];
const rubble = (x, z, radius, height) => ['rubble', x, z, radius, height];
const crater = (x, z, radius) => ['crater', x, z, radius];
const erode = f => ['erode', f];
const scorch = f => ['scorch', f];

const stage = (when, fire, ops) => ({ at: when, fire, ops });
const piece = (id, box, anchor, stages) => ({ id, box, anchor, stages });

/** Everything of one organ pipe (axis cx, cz) from height y0 up to y1. */
const pipe = (cx, cz, y0, y1 = 95) => cut(cx - 5, y0, cz - 5, cx + 5, y1, cz + 5);
/** A pipe's plinth, from the layer under its molten core (which starts at y0): the core loses its footing and falls. */
const footing = (cx, cz, y0) => cut(cx - 5, y0 - 1, cz - 5, cx + 5, y0 + 3, cz + 5);
/** A run of the screen wall in front of the organ, from height y0 up. */
const screen = (z0, z1, y0) => cut(990, y0, z0, 991, 53, z1);

/** Belfry pylon at (897, cz): the lantern goes, then the bell chamber, then the tower falls west. */
const belfry = (id, cz, waves) => piece(id, [891, 34, cz - 6, 903, 76, cz + 6], [894, 37, cz], [
  stage(at(waves[0], 250), 1, [cut(897, 67, cz - 3, 900, 76, cz + 3), cut(899, 45, cz - 1, 899, 49, cz + 1), erode(0.05), scorch(0.25), crater(890, cz + (cz < 160 ? -7 : 7), 3)]),
  stage(at(waves[1], 1100), 2, [cut(894, 58, cz - 3, 900, 76, cz + 3), cut(895, 41, cz - 2, 895, 49, cz + 2), erode(0.1), scorch(0.45), rubble(890, cz, 4, 2)]),
  stage(at(waves[2], 2600), 3, [['topple', 'west'], rubble(889, cz, 5, 3), rubble(881, cz + (cz < 160 ? -3 : 3), 4, 2), scorch(0.6)]),
]);

/** Assembly gantry, legs on z0 and z0 + 13: the crane drops from the east end inward. */
const gantry = (id, z0, waves) => piece(id, [908, 33, z0 - 3, 944, 55, z0 + 16], [926, 36, z0 + 6], [
  stage(at(waves[0], 250), 1, [cut(923, 45, z0 + 1, 928, 55, z0 + 12), cut(935, 38, z0 + 4, 940, 46, z0 + 8), erode(0.08), scorch(0.3)]),
  stage(at(waves[1], 1100), 2, [cut(928, 43, z0 - 2, 944, 55, z0 + 15), cut(932, 36, z0 - 1, 944, 43, z0 + 14), cut(919, 38, z0 + 4, 929, 46, z0 + 8), erode(0.15), scorch(0.5), rubble(937, z0 + 7, 4, 2)]),
  stage(at(waves[2], 2600), 3, [cut(908, 37, z0 - 2, 944, 55, z0 + 15), scorch(0.75), rubble(916, z0 + 6, 4, 2), rubble(928, z0 + 8, 5, 2), crater(935, z0 + 4, 3)]),
]);

/** Bell smelter at (967, cz) on floor y0: stack off, the bell bursts, then only the hearth glows. */
const smelter = (id, cz, y0, waves) => piece(id, [952, y0 - 2, cz - 15, 982, y0 + 45, cz + 15], [953, y0 + 5, cz], [
  stage(at(waves[0], 500), 1, [cut(963, y0 + 35, cz - 4, 971, y0 + 45, cz + 4), cut(968, y0 + 14, cz - 12, 977, y0 + 20, cz - 5), erode(0.07), scorch(0.3)]),
  stage(at(waves[1], 2000), 3, [cut(952, y0 + 15, cz - 15, 982, y0 + 45, cz + 15), cut(953, y0 + 5, cz - 7, 961, y0 + 18, cz + 7), cut(962, y0 + 10, cz + 4, 982, y0 + 18, cz + 15), scorch(0.5),
    rubble(950, cz - 8, 4, 3), crater(946, cz + 8, 4)]),
  stage(at(waves[2], 4500), 3, [cut(952, y0 + 6, cz - 15, 982, y0 + 45, cz + 15), scorch(0.75), rubble(956, cz - 9, 5, 3), rubble(974, cz + 9, 4, 3), rubble(950, cz + 2, 4, 2)]),
]);

export default {
  sector: 'forge',
  line: 0,
  pieces: [
    belfry('belfry-north', 141, [1, 5, 8]),
    belfry('belfry-south', 180, [2, 6, 9]),

    gantry('gantry-north', 113, [2, 4, 7]),
    gantry('gantry-south', 192, [3, 5, 8]),

    piece('landing-north', [906, 33, 28, 962, 54, 106], [934, 34, 45], [
      stage(at(1, 400), 1, [crater(918, 48, 3.5), crater(949, 52, 3), cut(911, 43, 31, 916, 54, 41), scorch(0.2)]),
      stage(at(4, 1500), 2, [cut(909, 35, 30, 958, 54, 42), crater(944, 43, 5), crater(926, 49, 4), crater(917, 97, 3.5), scorch(0.45), rubble(927, 38, 3, 2), rubble(942, 37, 3, 2)]),
      stage(at(7, 3600), 2, [cut(909, 35, 92, 958, 54, 104), crater(935, 42, 6), crater(953, 60, 4), crater(915, 57, 4), crater(946, 98, 4), scorch(0.7), rubble(927, 97, 3, 2), rubble(955, 39, 3, 2)]),
    ]),
    // The southern field takes the parked ARK with it: holed, broken in two, burnt out.
    piece('landing-south', [906, 33, 216, 962, 54, 290], [934, 37, 274], [
      stage(at(2, 400), 1, [crater(920, 233, 3.5), crater(951, 231, 3), cut(919, 38, 272, 923, 45, 279), cut(939, 43, 218, 944, 54, 229), scorch(0.25)]),
      stage(at(6, 1500), 3, [cut(930, 36, 267, 937, 46, 281), cut(909, 35, 218, 958, 54, 230), crater(938, 237, 5), crater(917, 266, 3), scorch(0.5), rubble(934, 266, 4, 2), rubble(926, 226, 3, 2)]),
      stage(at(10, 3600), 2, [cut(916, 36, 267, 951, 46, 281), cut(909, 35, 276, 958, 54, 288), crater(945, 234, 4), crater(924, 239, 4), crater(953, 267, 3.5), scorch(0.75), rubble(925, 274, 4, 2), rubble(943, 274, 4, 2)]),
    ]),

    // Silos and the coal conveyor over the north lane.
    piece('coal-works', [980, 33, 42, 1008, 68, 90], [986, 41, 58], [
      stage(at(3, 400), 1, [cut(994, 46, 57, 997, 53, 63), cut(981, 49, 88, 984, 58, 92), erode(0.06), scorch(0.3)]),
      stage(at(6, 1500), 2, [cut(981, 47, 78, 984, 58, 104), cut(981, 38, 80, 984, 47, 82), cut(981, 38, 98, 984, 47, 100), cut(981, 49, 42, 994, 68, 55), erode(0.1), scorch(0.5), rubble(978, 69, 3, 2), rubble(979, 111, 3, 2)]),
      stage(at(9, 3600), 3, [cut(980, 41, 42, 1006, 68, 78), cut(980, 39, 71, 986, 60, 77), cut(980, 39, 105, 986, 60, 111), scorch(0.75), rubble(990, 57, 5, 3), rubble(1000, 70, 4, 2)]),
    ]),

    piece('cooling-towers', [977, 33, 228, 1009, 68, 281], [978, 41, 240], [
      stage(at(4, 400), 1, [cut(978, 46, 236, 985, 53, 244), cut(991, 53, 263, 1008, 60, 270), erode(0.05), scorch(0.3)]),
      stage(at(7, 1600), 2, [cut(977, 51, 228, 1000, 68, 242), cut(990, 48, 260, 1009, 62, 281), erode(0.1), scorch(0.5), rubble(975, 236, 4, 3), rubble(988, 263, 3, 2)]),
      stage(at(11, 4000), 3, [cut(977, 41, 228, 1001, 68, 252), cut(988, 39, 259, 1009, 62, 281), scorch(0.75), rubble(980, 233, 5, 3), rubble(987, 254, 4, 2), rubble(990, 273, 4, 2)]),
    ]),

    smelter('smelter-north', 116, 33, [3, 7, 10]),
    smelter('smelter-south', 205, 32, [4, 8, 11]),

    // The organ, outside in. Each group carries its stretch of the screen wall.
    piece('organ-north-end', [988, 39, 91, 1006, 76, 122], [992, 43, 107], [
      stage(at(2, 400), 1, [pipe(996, 96, 54), screen(100, 104, 42), erode(0.06), scorch(0.3)]),
      stage(at(5, 1400), 2, [pipe(996, 96, 44), pipe(999, 117, 59), screen(94, 112, 45), erode(0.1), scorch(0.5), rubble(986, 105, 3, 2)]),
      stage(at(8, 3200), 3, [pipe(998, 107, 44), pipe(999, 117, 44), footing(996, 96, 38), footing(998, 107, 37), footing(999, 117, 37), screen(94, 122, 41), scorch(0.75), rubble(986, 114, 4, 3), rubble(1004, 102, 4, 3)]),
    ]),
    piece('organ-south-end', [988, 40, 198, 1006, 76, 229], [992, 44, 213], [
      stage(at(3, 400), 1, [pipe(996, 224, 55), screen(216, 220, 43), erode(0.06), scorch(0.3)]),
      stage(at(6, 1400), 2, [pipe(996, 224, 45), pipe(999, 203, 60), screen(208, 226, 46), erode(0.1), scorch(0.5), rubble(985, 221, 3, 2)]),
      stage(at(9, 3200), 3, [pipe(998, 213, 45), pipe(999, 203, 45), footing(996, 224, 39), footing(998, 213, 38), footing(999, 203, 38), screen(198, 226, 42), scorch(0.75), rubble(986, 219, 4, 3), rubble(1004, 218, 4, 3)]),
    ]),
    piece('organ-north-mid', [988, 39, 123, 1007, 84, 144], [992, 43, 133], [
      stage(at(4, 400), 1, [pipe(1001, 128, 68), screen(130, 136, 42), erode(0.06), scorch(0.3)]),
      stage(at(7, 1500), 2, [pipe(1001, 128, 46), pipe(1001, 139, 66), screen(123, 143, 45), erode(0.1), scorch(0.5), rubble(985, 134, 4, 3)]),
      stage(at(10, 3600), 3, [pipe(1001, 139, 44), footing(1001, 128, 38), footing(1001, 139, 38), screen(123, 143, 40), scorch(0.75), rubble(986, 127, 4, 3), rubble(985, 139, 3, 2), rubble(1008, 133, 4, 3)]),
    ]),
    piece('organ-south-mid', [988, 39, 176, 1007, 84, 197], [992, 43, 187], [
      stage(at(5, 400), 1, [pipe(1001, 192, 68), screen(184, 190, 42), erode(0.06), scorch(0.3)]),
      stage(at(8, 1500), 2, [pipe(1001, 192, 46), pipe(1001, 181, 66), screen(177, 197, 45), erode(0.1), scorch(0.5), rubble(985, 186, 4, 3)]),
      stage(at(11, 3600), 3, [pipe(1001, 181, 44), footing(1001, 192, 38), footing(1001, 181, 37), screen(177, 197, 40), scorch(0.75), rubble(986, 193, 4, 3), rubble(985, 181, 3, 2), rubble(1008, 187, 4, 3)]),
    ]),
    piece('organ-north-pipe', [995, 39, 143, 1009, 90, 154], [996, 42, 149], [
      stage(at(5, 500), 1, [cut(996, 61, 146, 999, 67, 152), cut(996, 80, 143, 1001, 90, 148), erode(0.05), scorch(0.35)]),
      stage(at(9, 1900), 2, [pipe(1002, 149, 72), cut(996, 54, 148, 999, 59, 153), erode(0.1), scorch(0.55), rubble(995, 141, 3, 2)]),
      stage(at(11, 4200), 3, [['topple', 'north'], footing(1002, 149, 37), scorch(0.8), rubble(1003, 141, 5, 3), rubble(1005, 124, 4, 3)]),
    ]),
    piece('organ-south-pipe', [995, 39, 166, 1009, 90, 177], [996, 42, 171], [
      stage(at(6, 500), 1, [cut(996, 61, 168, 999, 67, 174), cut(996, 80, 172, 1001, 90, 177), erode(0.05), scorch(0.35)]),
      stage(at(10, 1900), 2, [pipe(1002, 171, 72), cut(996, 54, 167, 999, 59, 172), erode(0.1), scorch(0.55), rubble(995, 179, 3, 2)]),
      stage(at(12, 4200), 3, [['topple', 'south'], footing(1002, 171, 37), scorch(0.8), rubble(1003, 179, 5, 3), rubble(1005, 196, 4, 3)]),
    ]),

    // The great gate: spires first, then the north tower and the arch, and in the last wave all of it.
    piece('great-gate', [981, 37, 141, 993, 84, 179], [983, 42, 160], [
      stage(at(5, 600), 1, [cut(983, 73, 143, 991, 84, 151), cut(983, 77, 169, 991, 84, 177), cut(986, 56, 157, 988, 61, 163), erode(0.06), scorch(0.3)]),
      stage(at(9, 2400), 2, [cut(983, 55, 143, 991, 84, 151), cut(983, 67, 169, 991, 84, 177), cut(985, 52, 151, 989, 64, 169), erode(0.12), scorch(0.5),
        rubble(980, 148, 3, 3), rubble(981, 160, 3, 2)]),
      stage(at(12, 5500), 3, [cut(983, 43, 143, 991, 84, 151), cut(983, 46, 169, 991, 84, 177), cut(990, 37, 149, 991, 60, 150), cut(990, 37, 170, 991, 60, 171), cut(985, 36, 151, 991, 66, 169), scorch(0.8),
        rubble(980, 144, 4, 3), rubble(981, 175, 4, 3), rubble(982, 155, 3, 2), rubble(982, 165, 3, 2)]),
    ]),

    // The great pipe, tallest thing on the map. It comes down last, north along the broken organ.
    piece('organ-great-pipe', [995, 39, 154, 1009, 94, 166], [996, 42, 160], [
      stage(at(6, 700), 1, [cut(996, 63, 157, 999, 70, 163), cut(996, 84, 154, 1002, 94, 159), erode(0.05), scorch(0.35)]),
      stage(at(10, 3000), 3, [pipe(1002, 160, 78), cut(996, 52, 155, 999, 59, 160), cut(996, 68, 160, 1000, 75, 166), erode(0.1), scorch(0.6),
        rubble(994, 154, 3, 2), rubble(994, 166, 3, 2)]),
      stage(at(12, 6500), 3, [['topple', 'north'], footing(1002, 160, 37), scorch(0.9),
        rubble(1003, 150, 6, 4), rubble(1005, 136, 5, 3), rubble(1006, 123, 4, 3), crater(985, 154, 3.5)]),
    ]),
  ],
};
