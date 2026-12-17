// The Long Watch map metadata: `mapMeta.conquest` (flags A..E, HQs, vehicle
// pads, roads, crossings: kits, deploy screen, markers and minimap read it)
// and `mapMeta.invasion` (the five defence lines). Every y is resolved from
// the pure terrain (feet = top voxel + 1.02), so no voxels are built here.
import { battlefieldMetadata, deepFreeze, round2 } from '../battlefield-layout.js';
import { flagCacheSpot } from '../../flag-cache.js';
import {
  LONGWATCH_BASES, LONGWATCH_BOSS_ENTRY, LONGWATCH_DIMENSIONS, LONGWATCH_FORGE, LONGWATCH_LINES, LONGWATCH_PLAN, LONGWATCH_ROADS, LONGWATCH_SECTORS,
} from './plan.js';
import { longwatchTopY, longwatchTerrain } from './terrain.js';

const FEET = 1.02;
const feetY = (x, z) => round2(longwatchTopY(x, z) + FEET);
const feet = (x, z) => ({ x, y: feetY(x, z), z });

function buildInvasion() {
  return {
    lines: LONGWATCH_LINES.map(l => ({
      n: l.n, name: l.name, flag: l.flag,
      post: { ...feet(l.post.x, l.post.z), radius: l.post.radius },
      buildZone: { ...l.buildZone },
      spawns: l.spawns.map(r => ({ ...r })),
      deploy: l.deploy.map(([x, z, yaw]) => ({ ...feet(x, z), yaw })),
      airEntry: l.airEntry.map(([x, z, rise]) => ({ x, y: Math.min(LONGWATCH_DIMENSIONS.sy - 4, longwatchTopY(x, z) + rise), z })),
      vehiclePads: l.vehiclePads.map(p => ({ id: `line${l.n}-${p.type}`, type: p.type, ...feet(p.x, p.z), yaw: p.yaw })),
      // Additive: the sector's three ground lanes, [[x, z], ...] from the enemy side.
      lanes: l.lanes.map(lane => ({ id: lane.id, points: lane.points.map(p => [p[0], p[1]]) })),
    })),
    forge: { ...LONGWATCH_FORGE },
    bossEntry: { ...LONGWATCH_BOSS_ENTRY },
  };
}

function buildRoads() {
  return LONGWATCH_ROADS.map(road => {
    const points = [];
    road.points.forEach(([x, z], i) => {
      if (i) {
        const [px, pz] = road.points[i - 1], n = Math.ceil(Math.hypot(x - px, z - pz) / 10);
        for (let k = 1; k < n; k++) {
          const ix = round2(px + (x - px) * k / n), iz = round2(pz + (z - pz) * k / n);
          points.push([ix, feetY(ix, iz), iz]);
        }
      }
      points.push([x, feetY(x, z), z]);
    });
    return { id: road.id, kind: road.kind, width: road.width, points };
  });
}

let bundle = null;
function longwatchBundle() {
  if (bundle) return bundle;
  const terrain = longwatchTerrain(), { sx } = terrain;
  const waterY = (x, z) => {
    const i = Math.floor(z) * sx + Math.floor(x);
    return terrain.water[i] > terrain.heights[i] ? terrain.water[i] : 0;
  };
  const center = { x: LONGWATCH_PLAN.center[0], z: LONGWATCH_PLAN.center[1] };
  const flags = LONGWATCH_PLAN.flags.map(f => {
    const line = LONGWATCH_LINES.find(l => l.flag === f.id);
    const row = {
      id: f.id, name: f.name, site: f.site, ...feet(f.x, f.z), radius: f.radius, home: f.home,
      // The number over the mast: Invasion counts its lines 1 (east) to 5 (home), flags run E to A.
      badge: String(70 - f.id.charCodeAt(0)),
      spawns: line.deploy.map(([x, z]) => feet(x, z)),
    };
    const cache = flagCacheSpot(row, { topY: longwatchTopY, waterY, center });
    return cache ? { ...row, cache } : row;
  });
  const bases = {}, vehicleSpawns = [];
  for (const team of ['alpha', 'bravo']) {
    const b = LONGWATCH_BASES[team];
    bases[team] = { id: team, name: b.name, ...feet(b.x, b.z), radius: b.radius, spawns: b.spawns.map(([x, z]) => feet(x, z)) };
    for (const p of b.vehiclePads) vehicleSpawns.push({ id: `${team}-${p.type}`, team, type: p.type, ...feet(p.x, p.z), yaw: p.yaw });
  }
  const conquest = {
    version: 2,
    flags,
    bases,
    combatArea: { ...LONGWATCH_PLAN.combatArea },
    vehicleSpawns,
    airfields: [],
    roads: buildRoads(),
    crossings: LONGWATCH_PLAN.crossings.map(c => ({ id: c.id, kind: c.kind, x: c.x, y: feetY(c.x, c.z), z: c.z, width: c.width })),
    waterways: [],
    weather: 'dusk',
    dressing: LONGWATCH_SECTORS.flatMap(s => (s.dressing ?? []).map(w => ({
      id: w.id, kind: 'wreck', type: w.type, x: w.x + 0.5, y: longwatchTopY(w.x, w.z) + w.rise, z: w.z + 0.5,
    }))),
  };
  const landmarks = [
    ...flags.map(f => ({ id: f.id, kind: 'flag', name: f.name, x: f.x, y: f.y, z: f.z, radius: f.radius })),
    { id: 'the-forge', kind: 'place', name: 'The Forge', ...feet(930.5, 160.5) },
    ...LONGWATCH_SECTORS.flatMap(s => (s.landmarks ?? []).map(l => ({
      id: l.id, kind: l.kind, x: l.x, y: longwatchTopY(l.x, l.z) + l.rise, z: l.z, ...(l.primary ? { primary: true } : {}),
    }))),
  ];
  const ladders = LONGWATCH_SECTORS.flatMap(s => s.ladders ?? []);
  bundle = deepFreeze({ conquest, landmarks, ladders, invasion: buildInvasion() });
  return bundle;
}

/** Lazily derived (the terrain builds on first access), stable frozen layout view. */
export const LONGWATCH_LAYOUT = Object.freeze({
  get conquest() { return longwatchBundle().conquest; },
  get invasion() { return longwatchBundle().invasion; },
  get landmarks() { return longwatchBundle().landmarks; },
  get ladders() { return longwatchBundle().ladders; },
});

/** Map metadata of `longwatch`. Static: no voxel world needed. */
export function createLongwatchMetadata() {
  const b = longwatchBundle();
  return {
    ...battlefieldMetadata({
      id: 'longwatch',
      name: 'The Long Watch',
      dimensions: LONGWATCH_DIMENSIONS,
      groundLevel: 30,
      spawnBounds: { minX: 16, maxX: 1007, minZ: 16, maxZ: 303, minY: 16, maxY: 96 },
    }, b),
    invasion: structuredClone(b.invasion),
  };
}
