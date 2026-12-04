// Arena maps are sealed by a perimeter shell that rises to the world ceiling.
// Only its lower courses are DRAWN: above each column's rim the shell cells stay
// solid (server containment, movement, bots and projectiles read the same voxels
// as before), but the client leaves them out of the meshes and the light bake,
// so the sky and the map's backdrop show over the wall.
//
// Profiles: `depth` shell rings from the map edge, `rise` drawn courses above the
// floor block, `floor(x, z)` the ground along the wall (default flat GROUND),
// `crag` extra courses of noise on rock rims, `step` extra courses per ring
// outward (stepped rock), `merlon`/`turret` the Citadel's crenels and towers.
import { AIR, GROUND, SY } from './blocks.js';
import { getMapDimensions } from './dimensions.js';
import { fbm2 } from '../noise.js';
import { terrainHeight as foundryGround } from './terrain-foundry.js';

export const BOUNDARY_RIMS = Object.freeze({
  foundry: Object.freeze({ depth: 3, rise: 7, floor: foundryGround }),
  depot: Object.freeze({ depth: 3, rise: 8 }),
  citadel: Object.freeze({ depth: 3, rise: 7, merlon: 4, turret: 32 }),
  killhouse: Object.freeze({ depth: 3, rise: 9 }),
  // Titanfall arenas: a wallrun reaches 8 m above the last ground.
  harbor: Object.freeze({ depth: 3, rise: 9 }),
  canyon: Object.freeze({ depth: 3, rise: 9, crag: 2, step: 0.5 }),
  reactor: Object.freeze({ depth: 4, rise: 8 }),
  causeway: Object.freeze({ depth: 4, rise: 10 }),
  caldera: Object.freeze({ depth: 3, rise: 8 }),
  solstice: Object.freeze({ depth: 9, rise: 6, crag: 2, step: 0.4 }),
  bikini_bottom: Object.freeze({ depth: 3, rise: 6, crag: 3, step: 1 }),
});

/** Rim value of a column that is not part of the shell: nothing is cut. */
const OPEN = 0x7fff;

function build(id, profile) {
  const { sx, sz } = getMapDimensions(id);
  const { depth, rise } = profile;
  const rim = new Int16Array(sx * sz).fill(OPEN);
  for (let z = 0; z < sz; z++) {
    for (let x = 0; x < sx; x++) {
      const dx = Math.min(x, sx - 1 - x), dz = Math.min(z, sz - 1 - z);
      const edge = Math.min(dx, dz);
      if (edge >= depth) continue;
      const northSouth = dz <= dx;
      const along = northSouth ? x : z;
      const side = northSouth ? (z < sz / 2 ? 0 : 1) : (x < sx / 2 ? 2 : 3);
      let top = GROUND + rise;
      if (profile.floor) {
        // The highest ground just inside this stretch of wall, so the rim follows
        // the hills without ever dipping under a walkable slope.
        const length = northSouth ? sx : sz;
        let high = 0;
        for (let k = -4; k <= 4; k++) {
          const a = Math.max(depth, Math.min(length - 1 - depth, along + k));
          const near = side === 0 || side === 2 ? depth : (northSouth ? sz : sx) - 1 - depth;
          high = Math.max(high, northSouth ? profile.floor(a, near) : profile.floor(near, a));
        }
        top = high + rise;
      }
      if (profile.step) top += Math.round((depth - 1 - edge) * profile.step);
      if (profile.crag) {
        const n = fbm2(along * 0.11, side * 17.3 + edge * 0.45, 4111, 3);
        top += Math.max(0, Math.min(profile.crag + 1, Math.round((n + 0.45) * profile.crag * 1.35)));
      }
      if (profile.merlon && edge === depth - 1 && along % profile.merlon < 2) top += 1;
      if (profile.turret) {
        const corner = dx < depth + 2 && dz < depth + 2;
        const phase = (along + profile.turret / 2) % profile.turret;
        if (corner) top = GROUND + rise + 4;
        else if (phase < 4) top = GROUND + rise + (edge === depth - 1 && (phase === 1 || phase === 2) ? 3 : 4);
      }
      rim[x + z * sx] = Math.min(SY - 1, top);
    }
  }
  const hides = (x, y, z) => x >= 0 && z >= 0 && x < sx && z < sz && y > rim[x + z * sx];
  return Object.freeze({
    id, sx, sz, depth, rim, hides,
    /** Rim (highest drawn y) of a shell column, or null off the shell. */
    rimAt: (x, z) => (x >= 0 && z >= 0 && x < sx && z < sz && rim[x + z * sx] !== OPEN ? rim[x + z * sx] : null),
    /** The voxel getter as drawn: hidden shell cells read as air. */
    wrap: (getBlock) => (x, y, z) => (hides(x, y, z) ? AIR : getBlock(x, y, z)),
  });
}

const cache = new Map();

/** The drawn rim of a map's perimeter shell, or null when its whole wall is drawn. */
export function boundaryRim(mapId) {
  if (!Object.hasOwn(BOUNDARY_RIMS, mapId)) return null;
  let rim = cache.get(mapId);
  if (!rim) cache.set(mapId, rim = build(mapId, BOUNDARY_RIMS[mapId]));
  return rim;
}
