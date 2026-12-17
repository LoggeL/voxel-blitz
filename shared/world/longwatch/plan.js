// The Long Watch (`longwatch`): the Invasion battlefield, 1024 x 96 x 320 m.
// West (x 0) is home, east (x 1024) the Choir's Forge. Five defence lines run
// west to east; the enemy takes them from line 1 (DORNFELD) back to line 5
// (LONGWATCH KEEP). North is -Z.
//
// Every sector file in ./sectors/ owns its ground, lanes, roads, set pieces
// and, where it has one, its line of the invasion layout; this module only
// assembles them. Pure data: no voxels and no heightfield are built here
// (terrain.js builds the ground, layout.js resolves every y from it).
import { LONGWATCH_DIMENSIONS } from '../dimensions.js';
import brueckenau from './sectors/brueckenau.js';
import dornfeld from './sectors/dornfeld.js';
import forge from './sectors/forge.js';
import kalkbruch from './sectors/kalkbruch.js';
import keep from './sectors/keep.js';
import staustufe from './sectors/staustufe.js';

export { LONGWATCH_DIMENSIONS };

/** All sectors, west to east. Bounds are contiguous: x0 inclusive, x1 exclusive. */
export const LONGWATCH_SECTORS = Object.freeze([keep, staustufe, brueckenau, kalkbruch, dornfeld, forge]);

export function sectorAt(x) {
  for (const s of LONGWATCH_SECTORS) if (x < s.bounds.x1) return s;
  return LONGWATCH_SECTORS.at(-1);
}

/** The defence lines, index 0 = line 1 (front, east) ... index 4 = line 5 (home, west). */
export const LONGWATCH_LINES = Object.freeze(LONGWATCH_SECTORS.filter(s => s.line)
  .map(s => Object.freeze({ ...s.line, sector: s.id, lanes: s.lanes }))
  .sort((a, b) => a.n - b.n));

export const LONGWATCH_FORGE = Object.freeze({ x0: 890, z0: 40, x1: 1010, z1: 280 });

/** Where the Choir's big ones enter, whichever line is the front: open ground at the back centre of the Forge. */
export const LONGWATCH_BOSS_ENTRY = Object.freeze({ x: 954, z: 153, w: 16, d: 14 });

/** Conquest HQs: `base` of the keep (alpha) and the Forge (bravo). */
export const LONGWATCH_BASES = Object.freeze({ alpha: keep.base, bravo: forge.base });

/** Wall signs of every sector, in the map-signs.js row format. */
export const LONGWATCH_SIGNS = Object.freeze(LONGWATCH_SECTORS.flatMap(sector => sector.signs || []));

export const LONGWATCH_ROADS = Object.freeze(LONGWATCH_SECTORS.flatMap(s => s.roads ?? []));
export const LONGWATCH_BRIDGES = Object.freeze(LONGWATCH_SECTORS.flatMap(s => s.bridges ?? []));

// Conquest owners of a plain (non-invasion) match: two lines each and a neutral middle.
const HOMES = Object.freeze({ A: 'alpha', B: 'alpha', C: null, D: 'bravo', E: 'bravo' });

/** Plan in the shape of the other battlefields' plans (battlefield-plans.js). */
export const LONGWATCH_PLAN = Object.freeze({
  dimensions: LONGWATCH_DIMENSIONS,
  center: Object.freeze([512, 160]),
  combatArea: Object.freeze({ minX: 16, maxX: 1008, minZ: 16, maxZ: 304 }),
  hqs: Object.freeze(Object.fromEntries(['alpha', 'bravo'].map(team => {
    const b = LONGWATCH_BASES[team];
    return [team, Object.freeze({ x: b.x, z: b.z, radius: b.radius, name: b.name })];
  }))),
  flags: Object.freeze([...LONGWATCH_LINES].sort((a, b) => a.flag.localeCompare(b.flag)).map(l => Object.freeze({
    id: l.flag, name: l.title, site: l.sector, x: l.post.x, z: l.post.z, radius: 16, home: HOMES[l.flag] ?? null,
  }))),
  river: Object.freeze({ points: Object.freeze([[524, 0], [524, 320]]), width: 28, depth: 5, surfaceY: 26 }),
  crossings: Object.freeze(LONGWATCH_BRIDGES.map(b => Object.freeze({
    id: b.id, kind: 'bridge', x: (b.x0 + b.x1 + 1) / 2, z: (b.z0 + b.z1 + 1) / 2, width: b.z1 - b.z0 + 1,
  }))),
  heights: Object.freeze({ bedrock: 0, waterSurface: 26, valleyMin: 30, valleyMax: 49, ridgeMax: 70, landmarkMax: 92 }),
});
