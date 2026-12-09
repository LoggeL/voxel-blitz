// DEPOT 07: a compact, walled rail goods yard, exactly point-symmetric about
// the centre. Brick goods sheds on the wall, two freight tracks with a
// shunter and wagons, a central signal box, a container yard under a yellow
// gantry, a water tower and a silo in the corners. Ground here, the
// structures and the layout data in setpiece-depot.js.
import { mulberry32 } from '../noise.js';
import {
  ASPHALT, BRICK, COBBLE_WALL, CONCRETE, DUST_FLOOR, PALE, SOOT_BRICK, STONE, SX, SZ,
} from './blocks.js';
import { generateFlatBase } from './flatmaps.js';
import {
  DEPOT_LAYOUT, addDepotOperations, addDepotPerimeter, addDepotSetpieces, depotPainter,
} from './setpiece-depot.js';

/**
 * Yard floor. Gravel, asphalt and concrete resist blasts as the old concrete
 * floor did (112); ballast (96), kerbs (94), stone patches (92) and the brick
 * aprons (82 to 84) crater a little more easily.
 */
function paintGround(world) {
  const p = depotPainter(world);
  const { tracks, crossing, haul, connector } = DEPOT_LAYOUT;
  p.floor(3, 3, SX - 4, SZ - 4, DUST_FLOOR);

  // Oil-darkened and repaired patches keep the gravel from reading flat.
  const rng = mulberry32(20261205);
  for (let i = 0; i < 46; i++) {
    const x = 4 + Math.floor(rng() * 58), z = 4 + Math.floor(rng() * (SZ - 11));
    const w = Math.floor(rng() * 3), d = Math.floor(rng() * 3);
    p.floor(x, z, x + w, z + d, rng() < 0.6 ? STONE : CONCRETE);
  }

  // Red brick loading apron before the shed, concrete hardstand in the yard.
  p.floor(22, 13, 47, 16, BRICK);
  p.floor(18, 59, 57, 90, CONCRETE);
  p.floor(18, 59, 57, 59, SOOT_BRICK);
  p.floor(18, 90, 57, 90, SOOT_BRICK);
  // Dark brick forecourt round the signal box and the station platform.
  p.floor(53, 34, 63, 37, SOOT_BRICK);
  p.floor(27, 27, 31, 36, BRICK);

  // Roads: asphalt with stone kerbs.
  p.floor(3, haul[0], SX - 4, haul[1], ASPHALT);
  p.floor(3, haul[0] - 1, SX - 4, haul[0] - 1, PALE);
  p.floor(connector[0], 3, connector[1], SZ - 4, ASPHALT);
  p.floor(connector[0] - 1, 3, connector[0] - 1, haul[0] - 1, PALE);
  p.floor(connector[1] + 1, 3, connector[1] + 1, haul[0] - 1, PALE);

  // Track ballast right across the yard, paved flush where the road crosses.
  for (const z of tracks) {
    p.floor(3, z, SX - 4, z + 2, COBBLE_WALL);
    p.floor(crossing[0], z, crossing[1], z + 2, STONE);
  }
}

export function generateDepotInto(world, blocks, heights) {
  generateFlatBase(world, blocks, heights);
  paintGround(world);
  addDepotPerimeter(world);
  addDepotSetpieces(world);
  addDepotOperations(world);
}
