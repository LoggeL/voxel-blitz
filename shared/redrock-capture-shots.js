import { REDROCK_PLAN } from './world/redrock-plan.js';
import { redrockSurfaceY } from './world/redrock-terrain.js';

// Redrock Canyon cameras for map-capture-shots.js, placed from REDROCK_PLAN
// anchors exactly like the Frontier ground shots: each end is [x, z, lift]
// and stands `lift` metres above the planned terrain (redrockSurfaceY), so
// the heightfield is only built when a Redrock shot is read.

const flag = (id) => REDROCK_PLAN.flags.find((entry) => entry.id === id);
const [A, B, C, D, E] = ['A', 'B', 'C', 'D', 'E'].map(flag);
const HQ = REDROCK_PLAN.hqs.alpha;

/** The planned surface the Redrock anchors stand on. */
export const redrockCaptureSurface = redrockSurfaceY;

export function redrockCaptureShots({ groundShot, headShot, overview }) {
  const shot = (id, from, to, fov, options) => groundShot(id, from, to, fov, { ...options, map: 'redrock', surface: 'redrock' });
  const head = (id, range, at, from, to, fov) => headShot('redrock', id, range, at, from, to, fov);
  return [
    // West HQ plateau edge looking east across the mesas toward the dam towers.
    shot('vista', [HQ.x + 70, HQ.z - 18, 9], [C.x, C.z, 12], 62),
    // Palmera Oasis: the pool and palms, the adobe court behind.
    shot('oasis', [A.x + 10, A.z + 52, 7], [A.x - 6, A.z - 6, 3], 70),
    // Copperhead Mine: headframe and ore hoppers from the haul road.
    shot('mine', [B.x - 40, B.z - 30, 7], [B.x + 6, B.z + 4, 10], 68),
    // Redrock Dam from the canyon floor downstream: spillway, intake towers.
    shot('dam', [C.x - 4, C.z + 68, 2.6], [C.x, C.z + 2, 9], 72),
    // Along the dam crest road, east, the reservoir on the left.
    shot('dam-crest', [C.x - 44, C.z - 1, 3.4], [C.x + 30, C.z - 4, 2], 74),
    // Mesa Radar: the radome and dish tower on the east mesa.
    shot('radar', [D.x - 10, D.z + 52, 9], [D.x + 30, D.z + 18, 12], 66),
    // Sulphur Railhead: water tower, station and the yellow heaps.
    shot('railhead', [E.x - 44, E.z - 26, 8], [E.x + 14, E.z + 22, 10], 66),
    // The rail trestle over the south canyon, from the canyon floor below it.
    shot('trestle', [C.x + 4, 548, 2.6], [C.x, 500, 10], 70),
    // The reservoir from the north-west shore toward the dam.
    shot('reservoir', [C.x - 60, 250, 8], [C.x, C.z - 6, 4], 64),
    // One close shot per flag, at head height among the built things (walls,
    // windows, parapets, steel), where shaped cells show (docs/voxel-shapes.md).
    shot('oasis-close', [A.x + 13, A.z + 4, 1.8], [A.x + 30, A.z + 18, 5], 70),
    shot('mine-close', [B.x + 4, B.z - 16, 1.8], [B.x - 12, B.z + 16, 7], 72),
    shot('dam-close', [C.x - 26, C.z + 3, 2.2], [C.x + 4, C.z - 2, 4], 72),
    shot('radar-close', [D.x + 12, D.z + 6, 2], [D.x + 32, D.z + 14, 7], 68),
    shot('railhead-close', [E.x + 8, E.z - 4, 2], [E.x + 18, E.z + 20, 6], 70),
    // Building study cameras (docs/design/wave-2026-12-06/bldg): the headframe, the conveyor, the mill, the yard.
    shot('mesh-headframe', [214, 570, 2], [230.5, 552.5, 20], 62),
    shot('mesh-conveyor', [243, 546, 2.4], [250, 556, 9], 66),
    shot('mesh-mill', [B.x - 70, B.z - 44, 22], [B.x - 8, B.z + 6, 12], 66),
    shot('dress-yard', [B.x - 56, B.z - 46, 15], [B.x + 4, B.z + 2, 6], 58),
    // Head-height cameras, two per site: about 40 m and 90 m from the main structure, eye 1.6 m over the ground.
    head('oasis-40m', 40, [268, 254], [254, 292], [268, 254, 8], 66),
    head('oasis-90m', 90, [236, 250], [236, 340], [236, 250, 8], 52),
    head('mine-40m', 40, [238, 556], [245, 517], [238, 556, 12], 66),
    head('mine-90m', 90, [245, 552], [170, 600], [245, 552, 12], 52),
    head('dam-40m', 40, [384, 384], [372, 424], [384, 384, 8], 62),
    head('dam-90m', 90, [384, 384], [368, 474], [384, 384, 12], 52),
    head('radar-40m', 40, [566, 256], [526, 256], [566, 256, 12], 66),
    head('radar-90m', 90, [555, 250], [491.4, 313.6], [555, 250, 12], 52),
    head('railhead-40m', 40, [535, 560], [504, 534], [535, 560, 12], 66),
    head('railhead-90m', 90, [520, 556], [442, 511], [520, 556, 12], 52),
    head('well-40m', 40, [205, 410], [165.6, 403.1], [205, 410, 8], 66),
    head('well-90m', 90, [205, 410], [116, 394], [205, 410, 8], 52),
    head('post-40m', 40, [563, 410], [543, 375], [563, 410, 8], 66),
    head('post-90m', 90, [563, 410], [494, 468], [563, 410, 8], 52),
    head('butte-40m', 40, [428, 470], [421, 509], [428, 470, 17], 66),
    head('butte-90m', 90, [428, 470], [350, 515], [428, 470, 17], 52),
    overview(),
  ];
}
