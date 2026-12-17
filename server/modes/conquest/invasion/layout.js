// The defence lines of a match: `mapMeta.invasion` when the map has one, else a
// layout derived from the map's Conquest flags (debug rooms, tests).
import { INVASION_RULES } from '../../../../shared/invasion/rules.js';

const finite = point => point && [point.x, point.z].every(Number.isFinite);

/** True when `mapMeta` carries a usable Invasion layout. */
export function hasInvasionLayout(mapMeta) {
  const lines = mapMeta?.invasion?.lines;
  return Array.isArray(lines) && lines.length > 0 && lines.every(line => finite(line?.post));
}

function derivedLine(flag, n, count, size) {
  const spawnX = Math.min(size.sx - 30, flag.x + 120);
  const sides = [['north', -40], ['center', 0], ['south', 40]];
  const clampZ = z => Math.max(8, Math.min(size.sz - 28, z));
  return {
    n, name: flag.name ?? flag.id ?? `LINE ${n}`, flag: flag.id,
    post: { x: flag.x, y: flag.y, z: flag.z, radius: 12 },
    buildZone: { x0: Math.floor(flag.x - 20), z0: Math.floor(Math.max(0, flag.z - 60)), x1: Math.floor(flag.x + 70), z1: Math.floor(Math.min(size.sz - 1, flag.z + 60)) },
    spawns: sides.map(([side, dz]) => ({ side, x: spawnX, z: clampZ(flag.z + dz - 10), w: 20, d: 20 })),
    deploy: (flag.spawns?.length ? flag.spawns : [flag]).map(p => ({ x: p.x, y: p.y, z: p.z, yaw: p.yaw ?? -Math.PI / 2 })),
    airEntry: [{ x: spawnX, y: flag.y + 30, z: flag.z }],
    vehiclePads: [],
  };
}

/** `{ lines, forge, bossEntry }` with lines ordered front-most first (line 1 = index 0), or null. */
export function resolveLayout(mapMeta) {
  if (hasInvasionLayout(mapMeta)) {
    const lines = mapMeta.invasion.lines.slice().sort((a, b) => a.n - b.n);
    return { lines, forge: mapMeta.invasion.forge ?? null, bossEntry: mapMeta.invasion.bossEntry ?? null };
  }
  const flags = (mapMeta?.conquest?.flags ?? []).filter(finite).slice().sort((a, b) => b.x - a.x);
  if (!flags.length) return null;
  const size = { sx: mapMeta?.dimensions?.sx ?? 1024, sz: mapMeta?.dimensions?.sz ?? 320 };
  const picked = flags.slice(0, INVASION_RULES.lines);
  return { lines: picked.map((flag, i) => derivedLine(flag, i + 1, picked.length, size)), forge: null, bossEntry: null };
}
