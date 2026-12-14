import { ACCENT, AIR, DUST_WOOD, GROUND, METAL, PALE, TEAL_SIDING } from './blocks.js';

const freeze = values => Object.freeze(values.map(value => Object.freeze(value)));
const flipFace = face => ({ '+x': '-x', '-x': '+x', '+z': '-z', '-z': '+z' }[face]);

// Ironfjord (1024 x 112 x 1024): 168 curated fixtures (534 instanced faces <= 600,
// 3 draw calls, 0 dynamic lights). Every height `y` is the exact terrain/deck
// voxel top (fjordTopY), verified dry and clear of all 17 roads, runways,
// helipads, vehicle pads, spawns and HQ structures.
const FJORD_HQ_ALPHA = [
  ['koldvik-rw-nw', 'flood', 34, 42, 368, 'cyan', '+x'],
  ['koldvik-rw-wmid', 'flood', 34, 42, 512, 'cyan', '+x'],
  ['koldvik-rw-sw', 'flood', 34, 42, 656, 'cyan', '+x'],
  ['koldvik-hangar-fl', 'flood', 120, 42, 368, 'cyan', '-x'],
  ['koldvik-court-fl', 'flood', 84, 42, 492, 'amber', '+z'],
  ['koldvik-pool-fl', 'flood', 112, 42, 544, 'amber', '+x'],
  ['koldvik-app-nw', 'bollard', 38, 42, 342, 'cyan'],
  ['koldvik-app-ne', 'bollard', 66, 42, 342, 'cyan'],
  ['koldvik-app-sw', 'bollard', 38, 42, 682, 'cyan'],
  ['koldvik-app-se', 'bollard', 66, 42, 682, 'cyan'],
  ['koldvik-heli-n1', 'bollard', 138, 42, 416, 'cyan'],
  ['koldvik-heli-n2', 'bollard', 138, 42, 440, 'cyan'],
  ['koldvik-heli-s1', 'bollard', 138, 42, 584, 'cyan'],
  ['koldvik-heli-s2', 'bollard', 138, 42, 608, 'cyan'],
  ['koldvik-tower-s', 'bollard', 74, 42, 436, 'cyan'],
  ['koldvik-fuel-e', 'bollard', 99, 42, 406, 'amber'],
  ['koldvik-exit-n', 'bollard', 152, 42, 503, 'amber'],
  ['koldvik-exit-s', 'bollard', 152, 42, 521, 'amber'],
];
const fjordLight = ([id, kind, x, y, z, color, face]) => (face ? { id, kind, x, y, z, face, color } : { id, kind, x, y, z, color });
const FJORD_LIGHTS = [
  // Koldvik Airbase (Alpha HQ, y42) and exact point-mirror Skarvheim Airbase (Bravo HQ, y42).
  ...FJORD_HQ_ALPHA.map(fjordLight),
  ...FJORD_HQ_ALPHA.map(([id, kind, x, y, z, color, face]) => fjordLight([
    id.replace('koldvik', 'skarvheim'), kind, 1023 - x, y, 1023 - z, color, face ? flipFace(face) : undefined,
  ])),
  ...[
    // Flag A: Nordhavn Shipyard (amber dock floods + cyan harbor quay beacons)
    ['nordhavn-fl-nw', 'flood', 244, 27, 224, 'amber', '+z'],
    ['nordhavn-fl-sw', 'flood', 242, 31, 280, 'amber', '+x'],
    ['nordhavn-fl-ne', 'flood', 303, 26, 219, 'amber', '+z'],
    ['nordhavn-fl-quay', 'flood', 307, 28, 293, 'cyan', '-z'],
    ['nordhavn-quay-1', 'bollard', 300, 28, 296, 'cyan'],
    ['nordhavn-quay-2', 'bollard', 308, 26, 256, 'cyan'],
    ['nordhavn-quay-3', 'bollard', 312, 26, 273, 'cyan'],
    ['nordhavn-quay-4', 'bollard', 311, 25, 285, 'cyan'],
    ['nordhavn-yard-1', 'lantern', 254, 26, 246, 'amber'],
    ['nordhavn-yard-2', 'lantern', 277, 26, 219, 'amber'],
    ['nordhavn-yard-3', 'lantern', 294, 26, 228, 'amber'],
    ['nordhavn-yard-4', 'bollard', 296, 26, 266, 'amber'],
    ['nordhavn-yard-5', 'bollard', 284, 26, 286, 'amber'],
    ['nordhavn-yard-6', 'lantern', 246, 36, 294, 'warm'],
    ['nordhavn-app-w', 'lantern', 234, 31, 264, 'warm'],
    ['nordhavn-app-e', 'lantern', 332, 32, 214, 'warm'],
    // Flag B: Solberg Village (warm Nordic timber street lanterns & square floods)
    ['solberg-fl-e', 'flood', 345, 34, 759, 'warm', '-x'],
    ['solberg-fl-n', 'flood', 295, 36, 733, 'warm', '+z'],
    ['solberg-sq-1', 'lantern', 269, 36, 774, 'warm'],
    ['solberg-sq-2', 'lantern', 312, 36, 760, 'warm'],
    ['solberg-sq-3', 'lantern', 308, 36, 786, 'warm'],
    ['solberg-sq-4', 'lantern', 284, 36, 782, 'warm'],
    ['solberg-ch-1', 'lantern', 248, 37, 756, 'warm'],
    ['solberg-ch-2', 'lantern', 291, 36, 741, 'warm'],
    ['solberg-w-1', 'lantern', 256, 36, 764, 'warm'],
    ['solberg-w-2', 'lantern', 254, 36, 792, 'warm'],
    ['solberg-s-1', 'lantern', 301, 36, 801, 'warm'],
    ['solberg-s-2', 'lantern', 324, 36, 802, 'warm'],
    ['solberg-e-1', 'lantern', 334, 36, 786, 'warm'],
    ['solberg-n-1', 'lantern', 268, 37, 726, 'warm'],
    ['solberg-n-2', 'lantern', 326, 36, 740, 'warm'],
    ['solberg-se-1', 'lantern', 356, 33, 792, 'warm'],
    // Flag C: Valkyrie Viaduct (abutment floods, bridgehead lanterns & channel beacons)
    ['viaduct-fl-wn', 'flood', 462, 34, 222, 'amber', '+x'],
    ['viaduct-fl-ws', 'flood', 466, 34, 248, 'amber', '+x'],
    ['viaduct-fl-en', 'flood', 562, 34, 222, 'amber', '-x'],
    ['viaduct-fl-es', 'flood', 568, 32, 257, 'amber', '-x'],
    ['viaduct-ch-wn', 'bollard', 482, 34, 218, 'cyan'],
    ['viaduct-ch-ws', 'bollard', 483, 34, 254, 'cyan'],
    ['viaduct-ch-en', 'bollard', 540, 34, 210, 'cyan'],
    ['viaduct-ch-es', 'bollard', 544, 34, 257, 'cyan'],
    ['viaduct-app-w1', 'lantern', 446, 33, 224, 'warm'],
    ['viaduct-app-w2', 'lantern', 445, 33, 245, 'warm'],
    ['viaduct-app-e1', 'lantern', 578, 33, 224, 'warm'],
    ['viaduct-app-e2', 'lantern', 576, 33, 242, 'warm'],
    ['viaduct-span-w', 'lantern', 477, 34, 227, 'amber'],
    ['viaduct-span-e', 'lantern', 546, 34, 244, 'amber'],
    // Flag D: Bastion Citadel (naval cyan searchlights/quay beacons + amber keep court)
    ['citadel-fl-n', 'flood', 513, 32, 464, 'cyan', '-z'],
    ['citadel-fl-s', 'flood', 512, 32, 558, 'cyan', '+z'],
    ['citadel-fl-nw', 'flood', 475, 32, 480, 'cyan', '-x'],
    ['citadel-fl-se', 'flood', 550, 31, 542, 'cyan', '+x'],
    ['citadel-bh-wn', 'bollard', 467, 32, 502, 'cyan'],
    ['citadel-bh-ws', 'bollard', 467, 32, 520, 'cyan'],
    ['citadel-bh-en', 'bollard', 556, 32, 501, 'cyan'],
    ['citadel-bh-es', 'bollard', 556, 32, 519, 'cyan'],
    ['citadel-shore-n', 'bollard', 492, 32, 466, 'cyan'],
    ['citadel-shore-s', 'bollard', 532, 32, 558, 'cyan'],
    ['citadel-court-nw', 'lantern', 490, 36, 498, 'amber'],
    ['citadel-court-ne', 'lantern', 537, 34, 495, 'amber'],
    ['citadel-court-sw', 'lantern', 490, 36, 526, 'amber'],
    ['citadel-court-se', 'lantern', 534, 35, 526, 'amber'],
    ['citadel-ram-w1', 'bollard', 468, 31, 490, 'warm'],
    ['citadel-ram-e1', 'bollard', 554, 32, 532, 'warm'],
    ['citadel-ram-ne', 'bollard', 543, 32, 475, 'cyan'],
    ['citadel-ram-sw', 'bollard', 482, 32, 548, 'cyan'],
    // Flag E: Glacier Hydro (cyan spillway gate & gorge beacons + amber powerhouse approaches)
    ['hydro-fl-wn', 'flood', 462, 34, 772, 'cyan', '+x'],
    ['hydro-fl-ws', 'flood', 466, 34, 803, 'cyan', '+x'],
    ['hydro-fl-en', 'flood', 562, 34, 772, 'cyan', '-x'],
    ['hydro-fl-es', 'flood', 561, 34, 803, 'cyan', '-x'],
    ['hydro-gate-wn', 'bollard', 482, 34, 770, 'cyan'],
    ['hydro-gate-ws', 'bollard', 483, 34, 805, 'cyan'],
    ['hydro-gate-en', 'bollard', 542, 34, 770, 'cyan'],
    ['hydro-gate-es', 'bollard', 541, 34, 805, 'cyan'],
    ['hydro-crest-w', 'bollard', 478, 34, 780, 'cyan'],
    ['hydro-crest-e', 'bollard', 546, 34, 796, 'cyan'],
    ['hydro-app-w1', 'bollard', 446, 32, 778, 'amber'],
    ['hydro-app-w2', 'bollard', 443, 32, 795, 'amber'],
    ['hydro-app-e1', 'bollard', 578, 31, 778, 'amber'],
    ['hydro-app-e2', 'bollard', 574, 32, 794, 'amber'],
    // Flag F: Frostpeak Observatory (arctic cyan ridge floods & switchback beacons)
    ['frostpeak-fl-w', 'flood', 715, 52, 243, 'cyan', '+x'],
    ['frostpeak-fl-e', 'flood', 784, 52, 250, 'cyan', '-x'],
    ['frostpeak-fl-n', 'flood', 751, 52, 210, 'cyan', '+z'],
    ['frostpeak-fl-s', 'flood', 741, 52, 284, 'cyan', '-z'],
    ['frostpeak-r-1', 'bollard', 718, 52, 230, 'cyan'],
    ['frostpeak-r-2', 'bollard', 759, 52, 227, 'cyan'],
    ['frostpeak-r-3', 'bollard', 751, 52, 272, 'cyan'],
    ['frostpeak-r-4', 'bollard', 714, 52, 282, 'cyan'],
    ['frostpeak-sw-1', 'bollard', 678, 44, 274, 'cyan'],
    ['frostpeak-sw-2', 'bollard', 696, 44, 300, 'cyan'],
    ['frostpeak-sw-3', 'bollard', 792, 52, 234, 'cyan'],
    ['frostpeak-sw-4', 'bollard', 788, 52, 272, 'cyan'],
    // Flag G: Borealis Foundry (warm amber smelter floods, rail yard & boat-cove beacon)
    ['borealis-fl-nw', 'flood', 692, 34, 748, 'amber', '+x'],
    ['borealis-fl-ne', 'flood', 766, 34, 746, 'amber', '-x'],
    ['borealis-fl-sw', 'flood', 696, 34, 806, 'amber', '+x'],
    ['borealis-fl-se', 'flood', 770, 35, 809, 'amber', '-x'],
    ['borealis-fl-w', 'flood', 676, 33, 770, 'amber', '+x'],
    ['borealis-fl-n', 'flood', 730, 34, 726, 'amber', '+z'],
    ['borealis-yd-1', 'bollard', 712, 34, 784, 'amber'],
    ['borealis-yd-2', 'bollard', 759, 34, 773, 'amber'],
    ['borealis-yd-3', 'bollard', 728, 34, 808, 'amber'],
    ['borealis-yd-4', 'bollard', 758, 34, 808, 'amber'],
    ['borealis-yd-5', 'bollard', 692, 34, 786, 'warm'],
    ['borealis-yd-6', 'bollard', 776, 34, 766, 'warm'],
    ['borealis-app-w', 'lantern', 664, 29, 790, 'amber'],
    ['borealis-app-n', 'lantern', 738, 36, 712, 'amber'],
    ['borealis-app-e', 'lantern', 792, 40, 732, 'amber'],
    ['borealis-cove', 'bollard', 658, 31, 714, 'cyan'],
    // Six intermediate places & north/south fjord bridges
    ['warden-fl-n', 'flood', 211, 34, 487, 'amber', '+z'],
    ['warden-fl-s', 'flood', 251, 34, 531, 'amber', '-z'],
    ['warden-b-1', 'bollard', 216, 34, 522, 'warm'],
    ['warden-b-2', 'bollard', 256, 34, 500, 'warm'],
    ['krag-fl-n', 'flood', 769, 34, 493, 'amber', '+z'],
    ['krag-fl-s', 'flood', 801, 34, 535, 'amber', '-z'],
    ['krag-b-1', 'bollard', 812, 35, 498, 'warm'],
    ['krag-b-2', 'bollard', 768, 34, 522, 'warm'],
    ['skald-bh-n', 'bollard', 394, 28, 502, 'cyan'],
    ['skald-bh-s', 'bollard', 393, 28, 521, 'cyan'],
    ['skald-app-n', 'lantern', 368, 28, 502, 'amber'],
    ['skald-app-s', 'lantern', 368, 29, 522, 'amber'],
    ['avalanche-bh-n', 'bollard', 630, 30, 502, 'cyan'],
    ['avalanche-bh-s', 'bollard', 631, 30, 521, 'cyan'],
    ['avalanche-app-n', 'lantern', 656, 31, 502, 'amber'],
    ['avalanche-app-s', 'lantern', 656, 31, 522, 'amber'],
    ['rime-fl-w', 'flood', 170, 36, 320, 'amber', '+x'],
    ['rime-fl-e', 'flood', 203, 37, 343, 'amber', '-x'],
    ['pylon-b-n', 'bollard', 831, 42, 681, 'cyan'],
    ['pylon-b-s', 'bollard', 850, 42, 702, 'cyan'],
    ['nbridge-w', 'lantern', 478, 27, 98, 'warm'],
    ['nbridge-e', 'lantern', 546, 26, 114, 'warm'],
    ['nbridge-ch', 'bollard', 484, 27, 114, 'cyan'],
    ['sbridge-w', 'lantern', 478, 27, 910, 'warm'],
    ['sbridge-e', 'lantern', 546, 26, 926, 'warm'],
    ['sbridge-ch', 'bollard', 540, 28, 910, 'cyan'],
  ].map(fjordLight),
];

// Shared positions own the authoritative fixture and the luminous face together.
// All heights are absolute voxel heights, all lamps stand outside objective pads.
export const LARGE_MAP_LIGHTS = Object.freeze({
  harbor: freeze([
    ...[58, 85, 110].flatMap((z, index) => [
      { id: `quay-west-${z}`, kind: 'flood', x: 9, z, face: '+x', color: index === 1 ? 'amber' : 'cyan' },
      { id: `quay-east-${z}`, kind: 'flood', x: 182, z: 143 - z, face: '-x', color: index === 1 ? 'amber' : 'cyan' },
    ]),
    ...[[27, 62], [44, 81], [147, 62], [164, 81]].map(([x, z], index) =>
      ({ id: `dock-marker-${index}`, kind: 'bollard', x, z, color: index < 2 ? 'cyan' : 'amber' })),
  ]),
  canyon: freeze([
    ...[[26, 62], [44, 81], [147, 62], [165, 81], [79, 41], [112, 102], [44, 34], [147, 109]].map(([x, z], index) =>
      ({ id: `expedition-lantern-${index}`, kind: 'lantern', x, z, color: 'warm' })),
  ]),
  // Ashfall (point-symmetric about 223 - x, 175 - z): yard floods in team colours,
  // warm street lanterns on the block corners and round the arena rim.
  ashfall: freeze([
    ...[30, 58, 117, 145].flatMap(z => [
      { id: `militia-flood-${z}`, kind: 'flood', x: 4, z, face: '+x', color: 'cyan' },
      { id: `imc-flood-${z}`, kind: 'flood', x: 219, z: 175 - z, face: '-x', color: 'amber' },
    ]),
    ...[[44, 35], [69, 35], [82, 35], [105, 35], [118, 35], [141, 35], [154, 35], [179, 35], [83, 88], [112, 59]]
      .flatMap(([x, z], index) => [
        { id: `colony-lantern-${index}`, kind: 'lantern', x, z, color: 'warm' },
        { id: `colony-lantern-${index}-r`, kind: 'lantern', x: 223 - x, z: 175 - z, color: 'warm' },
      ]),
    // Raised work lamps (`y`: the voxel they stand on): the Pour Line rails, the blast-wall
    // tops, the rodeo perch decks (the arena-north one on the corner away from the Smelter
    // Hall breach's landing column), the yard tower booths and the ore docks.
    ...[[110, 13, 48], [113, 13, 64], [110, 13, 86], [55, 8, 73], [54, 8, 77], [67, 8, 73], [66, 8, 77],
      [44, 7, 103], [66, 7, 19], [88, 7, 59], [24, 12, 58], [28, 12, 58], [24, 12, 121], [28, 12, 121], [60, 3, 93]]
      .flatMap(([x, rise, z], index) => [
        { id: `work-lamp-${index}`, kind: 'bollard', x, y: GROUND + rise, z, color: 'warm' },
        { id: `work-lamp-${index}-r`, kind: 'bollard', x: 223 - x, y: GROUND + rise, z: 175 - z, color: 'warm' },
      ]),
  ]),
  fjord: freeze(FJORD_LIGHTS),
});

const faceNormal = face => face === '+x' ? [1, 0, 0] : face === '-x' ? [-1, 0, 0]
  : face === '-z' ? [0, 0, -1] : [0, 0, 1];

/**
 * Small, solid voxel fixtures; support cells include the entire grounded stem.
 * `light.y` (optional) is the voxel a raised fixture stands on (a deck, a wall top), GROUND otherwise.
 */
export function lightFixtureGeometry(light) {
  const cells = [];
  const { x, z } = light;
  const base = Number.isFinite(light.y) ? light.y : GROUND;
  const add = (dx, dy, dz, type) => cells.push([x + dx, base + dy, z + dz, type]);
  const surfaces = [];
  const panel = (face, rise, width, height) => {
    const normal = faceNormal(face);
    surfaces.push({ position: [x + 0.5 + normal[0] * 0.518, base + rise,
      z + 0.5 + normal[2] * 0.518], normal, width, height });
  };
  if (light.kind === 'flood') {
    for (let rise = 1; rise <= 7; rise++) add(0, rise, 0, rise === 2 ? ACCENT : METAL);
    const acrossX = light.face.endsWith('z');
    for (let across = -1; across <= 1; across++) {
      for (let rise = 8; rise <= 10; rise++) add(acrossX ? across : 0, rise,
        acrossX ? 0 : across, rise === 9 ? PALE : METAL);
    }
    panel(light.face, 9.5, 2.68, 0.72);
  } else {
    const top = light.kind === 'bollard' ? 2 : 4;
    for (let rise = 1; rise < top; rise++) add(0, rise, 0,
      light.kind === 'lantern' ? DUST_WOOD : METAL);
    add(0, top, 0, light.color === 'cyan' ? TEAL_SIDING : ACCENT);
    add(0, top + 1, 0, METAL);
    for (const face of ['+x', '-x', '+z', '-z']) panel(face, top + 0.5, 0.72, 0.72);
  }
  return { cells, surfaces, foundation: [x, base, z] };
}

export function addMapLightFixtures(world, map) {
  for (const light of LARGE_MAP_LIGHTS[map] || []) {
    const { cells, foundation } = lightFixtureGeometry(light);
    // Dressing never replaces a route structure authored by the geometry pass.
    if (world.getBlock(...foundation) === AIR || cells.some(([x, y, z]) => world.getBlock(x, y, z) !== AIR)) continue;
    for (const [x, y, z, material] of cells) world.setBlock(x, y, z, material);
  }
}
