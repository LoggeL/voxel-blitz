import { FRONTIER_PLAN } from './conquest-contract.js';
import { frontierSurfaceY } from './world/frontier-terrain.js';
import { getMapDimensions } from './world/dimensions.js';
import { redrockCaptureShots, redrockCaptureSurface } from './redrock-capture-shots.js';
import { fjordCaptureShots, fjordCaptureSurface } from './fjord-capture-shots.js';

const shot = (map, id, position, target, fov = 75, mode = null, options = {}) => Object.freeze({
  map,
  id,
  position: Object.freeze(position),
  target: Object.freeze(target),
  fov,
  mode,
  ...options,
});

const flag = (id) => FRONTIER_PLAN.flags.find((entry) => entry.id === id);
const [A, B, C, D, E] = ['A', 'B', 'C', 'D', 'E'].map(flag);
const HQ = FRONTIER_PLAN.hqs.alpha;

/**
 * Frontier v2 cameras, placed from FRONTIER_PLAN anchors: each end is
 * [x, z, lift] and stands `lift` metres above the terrain surface
 * (frontierSurfaceY), so the shots follow the authored relief. Positions are
 * resolved on first read. `stage` parks a capture-only hull pose (a hovering
 * helicopter, a jet in the air) for vehicle shots; `subject` frames a fleet
 * spawn from mapMeta. resolveMapCaptureShot() re-resolves against the loaded
 * world when that is not the planned one.
 */
// Planned surfaces per battlefield (`surface` on a shot, Frontier by default).
const PLANNED_SURFACES = Object.freeze({ frontier: frontierSurfaceY, redrock: redrockCaptureSurface, fjord: fjordCaptureSurface });
const plannedSurface = (entry) => PLANNED_SURFACES[entry?.surface] || frontierSurfaceY;

const groundShot = (id, from, to, fov, options = {}) => {
  let resolved = null;
  const resolve = () => (resolved ??= resolveAnchors(from, to, plannedSurface(options)));
  return Object.freeze({
    map: 'frontier', id, fov, mode: 'conquest', anchor: Object.freeze({ from: Object.freeze(from), to: Object.freeze(to) }),
    get position() { return resolve().position; },
    get target() { return resolve().target; },
    ...options,
  });
};

/**
 * Building study (docs/design/wave-2026-12-06/bldg): head-height cameras. The eye stands 1.6 m over the planned
 * surface, `range` is the nominal distance to the site's main structure (`at` = its x, z), so the same view can be
 * captured before and after every building change. Ids end in -40m / -90m.
 */
export const BLDG_HEAD_HEIGHT = 1.6;
const headShot = (map, id, range, at, from, to, fov) => groundShot(id, [from[0], from[1], BLDG_HEAD_HEIGHT], to, fov,
  { map, ...(map === 'redrock' ? { surface: 'redrock' } : {}), bldg: Object.freeze({ range, at: Object.freeze(at) }) });

function resolveAnchors(from, to, surfaceY) {
  const at = ([x, z, lift]) => Object.freeze([x, surfaceY(x, z) + lift, z]);
  return { position: at(from), target: at(to) };
}

/**
 * Battlefield airspace cameras (shared/world/airspace.js): absolute positions,
 * most of them over the apron beyond the map; `airspace` marks them.
 */
const airShotFor = (map) => (id, position, target, fov) => shot(map, id, position, target, fov, 'conquest', { airspace: true });
const airShot = airShotFor('frontier');

const battlefieldOverview = (map) => {
  const { sx, sz } = getMapDimensions(map);
  return shot(map, 'overview', [sx / 2, 1200, sz / 2], [sx / 2, 0, sz / 2], 75, 'conquest',
    { kind: 'orthographic', scale: Math.max(sx, sz) });
};
const frontierOverview = () => battlefieldOverview('frontier');

/** Frontier v2: the first sixty seconds, flag by flag, plus vehicles in the field. */
const FRONTIER_SHOTS = [
  // West HQ plateau edge looking down the valley: spire right, bridge ahead,
  // the works chimneys far right, the north ridge left, mountains beyond.
  groundShot('vista', [HQ.x + 74, HQ.z + 14, 9], [C.x, C.z - 6, 6], 64),
  groundShot('farm', [A.x - 34, A.z + 40, 7], [A.x + 6, A.z - 4, 5], 70),
  // Eye clear of the low cobble wall at the square's corner (inside it, the culled wall showed the sky).
  groundShot('village-street', [B.x - 12, B.z + 15, 1.7], [B.x + 6, B.z - 12, 9], 78),
  groundShot('bridge', [C.x - 30, C.z + 40, 4], [C.x + 4, C.z, 7], 70),
  groundShot('trenches', [D.x - 18, D.z + 16, 1.6], [D.x + 6, D.z - 8, 1.2], 78),
  // From the C approach (north-west): flag E ahead, the smelter hall and both
  // chimneys behind it, the cooling tower at the right edge.
  groundShot('works', [E.x - 46, E.z - 30, 10], [E.x + 18, E.z + 22, 18], 66),
  // The west tank on its motor-pool pad, framed toward the Ashgrove forest.
  groundShot('tank-forest', [HQ.x + 40, HQ.z + 150, 3.2], [HQ.x + 70, HQ.z + 200, 1], 60,
    { subject: Object.freeze({ vehicle: 'alpha-tank', from: Object.freeze([-7, 3.2, 9]), to: Object.freeze([0, 1.4, 0]) }) }),
  // A gunship hovering low over the river north of the iron bridge.
  groundShot('heli-river', [C.x - 26, C.z - 70, 9], [C.x + 6, C.z - 92, 16], 62,
    { stage: Object.freeze({ vehicle: 'alpha-helicopter', at: Object.freeze([C.x + 6, C.z - 92, 16]), yaw: 2.2 }) }),
  // A jet banking over the valley, the HQ plateau behind it.
  groundShot('jet-sky', [HQ.x + 150, HQ.z - 40, 70], [HQ.x + 190, HQ.z - 70, 82], 58,
    { stage: Object.freeze({ vehicle: 'alpha-plane', at: Object.freeze([HQ.x + 190, HQ.z - 70, 82]), yaw: -2.1 }) }),
  // Smoke over the burnt-out tank by the river west of C (mapMeta.conquest.dressing).
  groundShot('wreck-column', [C.x - 50, C.z + 70, 6], [C.x - 14, C.z + 30, 14], 66,
    { subject: Object.freeze({ landmark: 'wreck-tank-c-west', from: Object.freeze([-24, 6, 30]), to: Object.freeze([0, 10, 0]) }) }),
  // The west patrol boat at its north mooring, from off its port bow (mapMeta.conquest.vehicleSpawns).
  groundShot('boat-river', [C.x - 21, C.z - 182, 4], [C.x - 14, C.z - 173, 1], 62,
    { subject: Object.freeze({ vehicle: 'alpha-boat-north', from: Object.freeze([-7, 3, -9]), to: Object.freeze([0, 1.2, 0]) }) }),
  // The river as a waterway: an open reach above ford-north (an island, the north
  // mooring beyond), the ford itself, and the Iron Bridge arch from the water downstream.
  groundShot('river-reach', [388, 170, 7.5], [380, 232, 3], 66),
  groundShot('river-ford', [406, 294, 7], [389, 266, 0], 66),
  groundShot('river-iron-bridge', [386, 432, 8], [387, 384, -1], 62),
  // Past the west edge at cruise height, looking out over the apron to the ranges.
  airShot('airspace-west', [-90, 150, 384], [-700, 72, 330], 64),
  // From deep in the apron, back toward the map and its HQ plateau.
  airShot('airspace-return', [-620, 165, 230], [260, 58, 420], 62),
  // South of the map over the river valley, looking back up the river.
  airShot('airspace-river', [430, 120, 1040], [384, 40, 640], 64),
  // Standing at the west map edge, looking out.
  airShot('airspace-edge', [3.5, 58.7, 300], [-160, 62, 290], 74),
  // One close shot per flag, at head height among the built things (walls,
  // windows, roofs, steel), where shaped cells show (docs/voxel-shapes.md).
  groundShot('farm-close', [A.x - 12, A.z + 14, 1.8], [A.x - 28, A.z - 1, 4], 68),
  groundShot('village-close', [B.x - 2, B.z - 10, 1.7], [B.x + 4, B.z + 14, 4], 72),
  groundShot('bridge-close', [C.x - 12, C.z + 3, 2], [C.x - 26, C.z - 15, 4], 68),
  groundShot('trenches-close', [D.x - 27, D.z - 14, 2.6], [D.x - 13, D.z - 8, 0.8], 70),
  groundShot('works-close', [E.x - 4, E.z - 9, 2], [E.x + 16, E.z + 14, 9], 72),
  // Building study cameras (docs/design/wave-2026-12-06/bldg): St. Aldric's well, spire, church and roofs, the Iron Bridge
  // arch from the quay, the farm's wall at arm's length. Same ids as the study lanes, so their sheets stay comparable.
  groundShot('mesh-well', [271, 529, 1.8], [278.5, 523.5, 2.6], 62),
  groundShot('mesh-spire', [262, 506, 1.7], [263, 546.5, 31], 64),
  groundShot('mesh-roofs', [B.x - 40, B.z - 36, 26], [B.x - 4, B.z + 22, 10], 66),
  groundShot('mesh-bridge', [372, 405, 8], [384, 384, 12], 70),
  groundShot('fine-church', [274, 524, 2.2], [268, 546, 14], 66),
  groundShot('dress-roofs', [B.x - 50, B.z + 54, 24], [B.x + 2, B.z - 4, 7], 58),
  groundShot('dress-farm-wall', [A.x - 19, A.z + 9, 2.2], [A.x - 29, A.z - 1, 3.4], 62),
  // Head-height cameras, two per site: about 40 m and 90 m from the main structure, eye 1.6 m over the ground.
  headShot('frontier', 'farm-40m', 40, [224, 214], [244, 249], [222, 212, 9], 66),
  headShot('frontier', 'farm-90m', 90, [235, 228], [183, 302], [235, 222, 10], 52),
  headShot('frontier', 'village-40m', 40, [268, 538], [244.5, 503.5], [266, 540, 16], 66),
  headShot('frontier', 'village-90m', 90, [268, 525], [199, 467], [268, 525, 16], 52),
  headShot('frontier', 'bridge-40m', 40, [384, 384], [400, 423], [384, 384, 8], 66),
  headShot('frontier', 'bridge-90m', 90, [384, 384], [406, 470], [384, 384, 10], 52),
  headShot('frontier', 'bunkers-40m', 40, [514, 232], [483, 258], [514, 232, 12], 66),
  headShot('frontier', 'bunkers-90m', 90, [512.5, 232.5], [513, 322], [505, 236, 12], 52),
  headShot('frontier', 'works-40m', 40, [508.5, 557.5], [470, 556], [508.5, 557.5, 18], 66),
  headShot('frontier', 'works-90m', 90, [540, 548], [462, 503], [545, 548, 18], 52),
  headShot('frontier', 'halt-40m', 40, [272, 333], [237, 353], [272, 333, 9], 66),
  headShot('frontier', 'halt-90m', 90, [265, 330], [220, 408], [265, 330, 9], 52),
  headShot('frontier', 'depot-40m', 40, [512, 425], [520, 462], [512, 426, 6], 66),
  headShot('frontier', 'depot-90m', 90, [500, 428], [457, 502], [505, 428, 8], 52),
  headShot('frontier', 'signal-rock-40m', 40, [470, 167], [431, 174], [470, 167, 14], 66),
  headShot('frontier', 'signal-rock-90m', 90, [470, 167], [454, 78], [470, 167, 14], 52),
  headShot('frontier', 'quarry-40m', 40, [281, 596], [246, 616], [281, 596, 10], 66),
  headShot('frontier', 'quarry-90m', 80, [281, 596], [345, 640], [282, 596, 10], 52),
];

/** Frontier camera re-resolved against the loaded world (surface probe, mapMeta subjects). */
export function resolveMapCaptureShot(entry, { surfaceY = null, meta = null } = {}) {
  if (!entry?.anchor) return entry;
  const ground = typeof surfaceY === 'function' ? surfaceY : plannedSurface(entry);
  let { position, target } = resolveAnchors(entry.anchor.from, entry.anchor.to, ground);
  const subject = entry.subject;
  let focus = null;
  if (subject?.vehicle) {
    const spawn = meta?.conquest?.vehicleSpawns?.find((row) => row?.id === subject.vehicle);
    if (spawn) focus = { x: spawn.x, y: spawn.y, z: spawn.z, yaw: Number(spawn.yaw) || 0 };
  } else if (subject?.landmark) {
    // Site landmarks (mapMeta.landmarks) and battlefield dressing such as the
    // wreck props (mapMeta.conquest.dressing).
    const pattern = new RegExp(subject.landmark, 'i');
    const rows = [...(meta?.landmarks || []), ...(meta?.conquest?.dressing || [])];
    const mark = rows.find((row) => row && pattern.test(`${row.id} ${row.kind ?? ''} ${row.name ?? ''}`)
      && [row.x, row.y, row.z].every(Number.isFinite));
    if (mark) focus = { x: mark.x, y: ground(mark.x, mark.z), z: mark.z, yaw: 0 };
  }
  if (focus) {
    const turn = ([dx, dy, dz]) => {
      const c = Math.cos(focus.yaw), s = Math.sin(focus.yaw);
      return [focus.x + dx * c + dz * s, focus.y + dy, focus.z - dx * s + dz * c];
    };
    position = turn(subject.from); target = turn(subject.to);
  }
  let stage = entry.stage || null;
  if (stage) {
    const [x, z, lift] = stage.at;
    stage = { ...stage, position: [x, ground(x, z) + lift, z] };
  }
  return { ...entry, position: Object.freeze(position), target: Object.freeze(target), stage };
}

/** Stable, collision-independent cameras for truthful map-design captures. */
export const MAP_CAPTURE_SHOTS = Object.freeze([
  ...FRONTIER_SHOTS,
  // Square north-up frame over the whole authoritative extent.
  frontierOverview(),
  // Redrock Canyon (shared/redrock-capture-shots.js), overview included.
  ...redrockCaptureShots({ groundShot, headShot, overview: () => battlefieldOverview('redrock') }),
  // Ironfjord (shared/fjord-capture-shots.js), overview included.
  ...fjordCaptureShots({ groundShot, headShot, airShot: airShotFor('fjord'), overview: () => battlefieldOverview('fjord') }),
  shot('harbor', 'hero', [174, 80, 136], [94, 18, 68], 64),
  shot('harbor', 'cargo-lanes', [75, 19, 104], [98, 25, 61], 78),
  shot('harbor', 'freight-lightboxes', [65, 16.62, 61], [43, 23, 46], 76),
  shot('harbor', 'quay-floodlights', [21, 16.62, 61], [9.5, 23, 58.5], 74),
  shot('harbor', 'snd-site-a', [35, 16.62, 87], [35, 17, 71], 78, 'snd'),
  shot('harbor', 'snd-site-b', [155, 16.62, 87], [155, 17, 71], 78, 'snd'),
  shot('canyon', 'hero', [176, 92, 138], [96, 18, 70], 64),
  shot('canyon', 'dry-river', [100, 16.62, 88], [96, 24, 68], 78),
  shot('canyon', 'expedition-camp', [43, 16.62, 79], [29, 19, 60], 76),
  shot('canyon', 'river-lanterns', [87, 16.62, 49], [79, 19, 41], 80),
  shot('canyon', 'snd-site-a', [35, 16.62, 87], [35, 17, 71], 78, 'snd'),
  shot('canyon', 'snd-site-b', [155, 16.62, 60], [155, 17, 71], 78, 'snd'),
  // Ashfall (Titanfall arena): north-up plan (square viewport), the hero over the
  // cooling ring, and the pilot's-eye views of the lanes, alleys and bridges.
  shot('ashfall', 'overview', [112, 220, 88], [112, 0, 88], 75, null, { kind: 'orthographic', scale: 226 }),
  shot('ashfall', 'hero', [200, 58, 166], [104, 16, 80], 60),
  shot('ashfall', 'cooling-ring', [78, 16.62, 66], [114, 22, 90], 74),
  shot('ashfall', 'militia-yard', [14, 17.62, 96], [110, 21, 84], 72),
  shot('ashfall', 'hab-alley', [57.5, 16.62, 62.5], [57.5, 22, 38], 74),
  shot('ashfall', 'skybridge', [116, 28.62, 41], [70, 27, 45], 72),
  shot('ashfall', 'relay-nest', [137, 36.62, 46.5], [104, 15, 92], 70),
  shot('ashfall', 'boulevard', [36, 16.62, 27], [190, 22, 27], 70),
  // Ashfall feature shots (docs/titanfall.md §14): the Pour, the Pour Line deck, the blast-wall
  // slalom by the ore dock, the toppled crane over the boulevard, a yard tower and a rodeo perch,
  // the staggered lane cover on a ring road and the cross-street billboards.
  shot('ashfall', 'the-pour', [117.5, 21.5, 71.5], [109.5, 15, 86], 70),
  shot('ashfall', 'pour-line', [111.5, 28.62, 62], [111.5, 18, 88], 74),
  shot('ashfall', 'slalom', [45, 18.6, 75.5], [76, 19, 77], 74),
  shot('ashfall', 'crane', [116, 16.62, 31], [140, 26, 16], 72),
  shot('ashfall', 'yard-tower', [16, 18.6, 36], [27, 24, 56], 72),
  shot('ashfall', 'perch', [39.5, 18.5, 90.5], [45.5, 19.5, 100.5], 74),
  shot('ashfall', 'ring-road', [36.5, 22, 152], [36.5, 16, 60], 70),
  shot('ashfall', 'billboards', [75.5, 18, 68], [75.5, 26, 50], 72),
  shot('reactor', 'hero', [90, 38, 80], [64, 17, 46], 68, 'bastion'),
  shot('reactor', 'core', [67, 18, 68], [64, 18, 51], 75, 'bastion'),
  // Causeway: the dam corridor from the east, then the three stage yards.
  shot('causeway', 'hero', [162, 25, 88], [70, 15, 72], 68, 'bastion'),
  shot('causeway', 'east-gate', [128, 19, 96], [150, 17, 70], 76, 'bastion'),
  shot('causeway', 'pump-house', [96, 18, 52], [112, 17, 72], 76, 'bastion'),
  shot('causeway', 'extraction', [40, 19, 50], [16, 17, 72], 76, 'bastion'),
  shot('nuketown', 'snd-site-a', [36, 21, 58], [36, 15, 47], 72, 'snd'),
  shot('nuketown', 'snd-site-b', [95, 22, 60], [92, 15, 47], 72, 'snd'),
  shot('nuketown', 'hero', [105, 43, 73], [62, 20, 45], 66),
  shot('nuketown', 'street', [36, 17, 47], [71, 20, 48], 78),
  shot('nuketown', 'yellow-house', [66, 18, 55], [61, 22, 69], 78),
  shot('nuketown', 'green-house', [64, 18, 40], [67, 22, 26], 78),
  shot('nuketown', 'living-room', [62, 17, 68], [55, 17, 74], 85),
  shot('nuketown', 'backyard', [80, 20, 85], [59, 21, 73], 78),
  shot('nuketown', 'bedroom', [63, 23, 69], [68, 23, 73], 80),
  shot('nuketown', 'garden', [30, 18.5, 72], [43, 20, 77], 78),
  shot('nuketown', 'playground', [45, 18, 61], [37, 18, 68], 78),

  // Remaster spectator cameras, transformed at 48 Source units per voxel.
  // Site views deliberately include the CT underpass and B's raised window.
  shot('dust2', 'hero', [116, 105, 126], [64, 13, 48], 58),
  shot('dust2', 'long-a', [99, 20, 59], [98, 15.5, 31], 82),
  shot('dust2', 'catwalk', [61.5, 17, 59.5], [62, 14.5, 35], 80),
  shot('dust2', 't-spawn', [43.5, 21, 84.5], [27, 15.5, 72], 80),
  shot('dust2', 'b-tunnels', [26.177, 17.604, 46.583], [34.535, 15.84, 29.892], 80),
  shot('dust2', 'tunnel-stairs', [40.5, 18, 44.5], [45.5, 13.5, 43], 82),
  shot('dust2', 'snd-site-a', [102, 25, 28], [88, 15, 15], 78, 'snd'),
  shot('dust2', 'snd-site-b', [24, 24, 29], [33, 15, 16], 78, 'snd'),

  // ttt_minecraft_b5 replica: the island from the south-east, its landmarks
  // and the Nether below.
  shot('minecraft_b5', 'hero', [132, 92, 118], [60, 44, 44], 58),
  shot('minecraft_b5', 'lighthouse', [44.5, 46.5, 46.5], [28, 58, 27], 74),
  shot('minecraft_b5', 'nether-portal', [86.5, 55.5, 34.5], [89, 55, 24], 76),
  shot('minecraft_b5', 'nether', [58.5, 5.5, 44.5], [78, 5, 38], 80),
  shot('minecraft_b5', 'beach', [74.5, 39.6, 91.5], [52, 38.5, 68], 78),

  // ttt_waterworld replica: the pool hall from the cafe mezzanine, the flumes,
  // the deep end, the glass foyer and the traitor room.
  shot('waterworld', 'hero', [152, 21, 11], [72, 8, 96], 64),
  shot('waterworld', 'flumes', [70.5, 12, 110.5], [99, 26, 70], 74),
  shot('waterworld', 'wave-pool', [150.5, 11.5, 40.5], [60, 8, 70], 76),
  shot('waterworld', 'foyer', [70.5, 11, 175.5], [70, 10, 138], 74),
  shot('waterworld', 'traitor-room', [172.5, 12.5, 30.5], [178, 12, 17], 78),

  shot('foundry', 'hero', [64.5, 17.64, 82.5], [65, 23, 46]),
  shot('foundry', 'west-lane', [20.5, 13.64, 48.5], [65, 23, 46]),
  shot('foundry', 'north-forge', [64.5, 18.64, 49.5], [60, 21, 26]),
  shot('foundry', 'furnace-yard', [65, 19, 60], [79, 24, 36], 72),
  shot('foundry', 'snd-site-a', [50, 20.5, 83], [50, 18, 72], 70, 'snd'),
  shot('foundry', 'snd-site-b', [80, 20.5, 35], [80, 18, 24], 70, 'snd'),

  shot('depot', 'hero', [50.5, 24.5, 91.5], [64, 19, 46], 72),
  shot('depot', 'west-bay', [6.5, 22.5, 66.5], [38, 17, 40]),
  shot('depot', 'east-bay', [121.5, 22.5, 29.5], [90, 17, 56]),
  shot('depot', 'freight-truck', [50.5, 20.5, 28.5], [34, 17.5, 17], 76),

  shot('citadel', 'hero', [64.5, 16.64, 86.5], [63, 22, 28]),
  shot('citadel', 'market-tower', [40, 24, 84], [62, 25, 63], 70),
  shot('citadel', 'a-courtyard', [45.5, 16.64, 47.5], [27, 17, 24], 75, 'snd'),
  shot('citadel', 'b-compound', [86.5, 24.5, 77.5], [103, 20, 48], 72, 'snd'),
  shot('citadel', 'snd-site-a', [27.5, 20.5, 34.5], [27.5, 20.3, 24.5], 70, 'snd'),
  shot('citadel', 'snd-site-b', [103, 23.5, 59], [103, 23.3, 48], 70, 'snd'),

  shot('solstice', 'hero', [64.5, 27.5, 87.5], [64, 27, 42], 72),
  shot('solstice', 'solar-receiver', [84, 16.64, 78], [100, 28, 64], 76),
  shot('solstice', 'biodome', [48.5, 18.2, 73.5], [27, 21, 47], 72),
  shot('solstice', 'heliostat', [64.5, 18.2, 67.5], [64, 29, 42], 68),
  shot('solstice', 'turbine-hall', [73.5, 24.5, 81.5], [102, 22, 47], 72),
  shot('solstice', 'snd-site-a', [27.5, 19.5, 62], [27.5, 16.8, 49], 70, 'snd'),
  shot('solstice', 'snd-site-b', [116.5, 19, 48], [100, 16.8, 48], 70, 'snd'),

  shot('caldera', 'hero', [64.5, 17.64, 86.5], [64, 19, 40], 75),
  shot('caldera', 'reactor-deck', [41, 26, 62], [64, 25, 48], 72),
  shot('caldera', 'gate', [45.5, 17.64, 48.5], [25, 16, 48], 75),
  shot('caldera', 'vent', [64.5, 22.5, 68.5], [64, 19, 48], 72),
  shot('caldera', 'refinery', [91.5, 22.5, 66.5], [103, 19, 48], 72),
  shot('caldera', 'snd-site-a', [25.5, 20.5, 62], [25.5, 16, 47.5], 70, 'snd'),
  shot('caldera', 'snd-site-b', [102.5, 23.5, 62], [102.5, 19, 47.5], 70, 'snd'),

  shot('bikini_bottom', 'hero', [64.5, 34, 93.5], [64, 16, 40], 75),
  shot('bikini_bottom', 'conch-street', [8.5, 21, 30.5], [60, 20, 21], 72),
  shot('bikini_bottom', 'krusty-krab', [44.5, 21, 66.5], [26, 19, 52], 70),
  shot('bikini_bottom', 'chum-bucket', [82.5, 26, 30.5], [101.5, 21, 47.5], 70),
  shot('bikini_bottom', 'boating-school', [40.5, 24, 30.5], [63.5, 19, 47.5], 70),
  shot('bikini_bottom', 'flume', [36.5, 22, 64.5], [52, 18, 66], 72),
  shot('bikini_bottom', 'treedome', [70.5, 22, 64.5], [87, 19, 74.5], 70),
  shot('bikini_bottom', 'goo-lagoon', [39.5, 22, 86.5], [39, 15, 75], 72),
  shot('bikini_bottom', 'snd-site-a', [33.5, 19.5, 56.5], [24.5, 15.5, 46.5], 70, 'snd'),
  shot('bikini_bottom', 'snd-site-b', [101.5, 31, 59.5], [101.5, 18, 47.5], 70, 'snd'),
  shot('killhouse', 'hero', [38, 34, 81], [65, 16, 44], 72),
  shot('killhouse', 'control-yard', [43, 29, 41], [64, 28, 16], 72),
  shot('killhouse', 'firing-line', [35, 16.64, 87], [58, 17, 59], 76),
  shot('killhouse', 'long-lane', [64.5, 16.64, 85.5], [64, 16, 58], 65),
  shot('killhouse', 'killhouse-run', [14.5, 16.64, 53.5], [14.5, 18, 35], 75),
  shot('killhouse', 'room-one', [18, 16.64, 36], [24, 19, 27], 78),
]);

export function findMapCaptureShot(map, id = 'hero') {
  return MAP_CAPTURE_SHOTS.find((entry) => entry.map === map && entry.id === id) || null;
}

const site = (map, id, name, pkg, heads, study, pilot = false, flag = null) => Object.freeze({
  map, id, name, package: pkg, pilot, flag, heads: Object.freeze(heads), study: Object.freeze(study),
});
const pair = (id) => [`${id}-40m`, `${id}-90m`];

/**
 * The twelve building-study sites (docs/design/wave-2026-12-06/bldg): `heads` are the two head-height cameras
 * (about 40 m and 90 m), `study` the older cameras of the same site (the study lanes' ids, today's flag shots and
 * close shots). tools/pieces-capture.mjs selects cameras through this table; the Frontier and Redrock "places"
 * sites carry one camera pair per location. Pilots first (their shapes exist today).
 */
export const BLDG_CAPTURE_SITES = Object.freeze([
  site('frontier', 'village', 'St. Aldric', 'S-FB', pair('village'),
    ['village-street', 'village-close', 'mesh-well', 'mesh-spire', 'mesh-roofs', 'fine-church', 'dress-roofs'], true, 'B'),
  site('redrock', 'mine', 'Copperhead Mine', 'S-RB', pair('mine'),
    ['mine', 'mine-close', 'mesh-headframe', 'mesh-conveyor', 'mesh-mill', 'dress-yard'], true, 'B'),
  site('frontier', 'bridge', 'Iron Bridge', 'S-FC', pair('bridge'), ['bridge', 'bridge-close', 'mesh-bridge', 'river-iron-bridge'], false, 'C'),
  site('frontier', 'works', 'Kessler Works', 'S-FE', pair('works'), ['works', 'works-close'], false, 'E'),
  site('redrock', 'dam', 'Redrock Dam', 'S-RC', pair('dam'), ['dam', 'dam-crest', 'dam-close'], false, 'C'),
  site('redrock', 'railhead', 'Sulphur Railhead', 'S-RE', pair('railhead'), ['railhead', 'railhead-close'], false, 'E'),
  site('frontier', 'farm', 'Kestrel Farm', 'S-FA', pair('farm'), ['farm', 'farm-close', 'dress-farm-wall'], false, 'A'),
  site('redrock', 'radar', 'Mesa Radar', 'S-RD', pair('radar'), ['radar', 'radar-close'], false, 'D'),
  site('redrock', 'oasis', 'Palmera Oasis', 'S-RA', pair('oasis'), ['oasis', 'oasis-close'], false, 'A'),
  site('frontier', 'bunkers', 'Ridge Bunkers', 'S-FD', pair('bunkers'), ['trenches', 'trenches-close'], false, 'D'),
  site('frontier', 'places', 'Frontier places', 'S-FP',
    [...pair('halt'), ...pair('depot'), ...pair('signal-rock'), ...pair('quarry')], [], false, null),
  site('redrock', 'places', 'Redrock places', 'S-RP', [...pair('well'), ...pair('post'), ...pair('butte')], [], false, null),
]);

/** The V0 capture matrix: desktop on HIGH, phone sizes on LOW with touch emulation. */
export const BLDG_CAPTURE_MATRIX = Object.freeze([
  Object.freeze({ quality: 'high', size: '1440x900', touch: false }),
  Object.freeze({ quality: 'high', size: '1280x720', touch: false }),
  Object.freeze({ quality: 'low', size: '844x390', touch: true }),
  Object.freeze({ quality: 'low', size: '390x844', touch: true }),
]);

/** Names the package briefs use for study cameras (`frontier/church` is `frontier/fine-church`). */
export const BLDG_SHOT_ALIASES = Object.freeze({
  'frontier/church': 'fine-church', 'frontier/roofs': 'mesh-roofs', 'frontier/spire': 'mesh-spire', 'frontier/well': 'mesh-well',
  'frontier/arch': 'mesh-bridge', 'frontier/farm-wall': 'dress-farm-wall',
  'redrock/headframe': 'mesh-headframe', 'redrock/conveyor': 'mesh-conveyor', 'redrock/mill': 'mesh-mill', 'redrock/yard': 'dress-yard',
});
