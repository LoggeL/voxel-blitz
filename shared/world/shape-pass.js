// The guarded writer of the Conquest shape pass (docs/voxel-shapes.md,
// "Authoring"). After a map generator has built every voxel, one module per
// site carves the built things through `createShapePass`. The pass only
// replaces: a shaped cell was solid before and keeps its block id, so the
// coarse world every other system reads is the one without shapes. Whatever a
// rule protects stays a full block.
//
// Generator code: never import worlddata.js or templates.js from here
// (templates.js imports the generators).

import {
  AIR, ASPHALT, BB_SAND, BEDROCK, BIRCH_LOG, COBBLE_WALL, CONCRETE, DIRT, DRY_GRASS, DUST_FLOOR, DUST_ROCK, DUST_SANDSTONE,
  DUST_WOOD, FIELD_WHEAT, FLUID_BLOCKS, GRASS, GRAVEL, LEAVES, MC_CACTUS, MC_CLAY, MC_COBBLE, MC_GRAVEL, MC_LOG,
  MC_MOSSY, MEADOW, MUD, PALE, PINE_LEAVES, PINE_NEEDLES, PLANK, SAND, SCORCHED_EARTH, STONE, WOOD, isSolidBlock,
} from './blocks.js';
import { shapeHasMaterial, uniformMaterial } from './voxel-shapes.js';
import { FRONTIER_CELL_KIND as KIND, FRONTIER_PLATEAUS, FRONTIER_RUNWAYS, frontierTerrain } from './frontier-terrain.js';
import { REDROCK_PLATEAUS, REDROCK_RUNWAYS, redrockTerrain } from './redrock-terrain.js';
import { FJORD_PLATEAUS, FJORD_RUNWAYS, fjordTerrain } from './fjord-terrain.js';
import { createLongwatchMetadata } from './longwatch/layout.js';
import { longwatchTerrain } from './longwatch/terrain.js';
import { createFrontierMetadata } from './frontier-sites/layout.js';
import { createRedrockMetadata } from './redrock-sites/layout.js';
import { createFjordMetadata } from './fjord-sites/layout.js';
import { REDROCK_LOCATIONS } from './redrock-sites/locations.js';
import { DAM_TUNING } from '../map-events/dam.js';
import { SLUICES } from '../map-events/weir.js';
import { SLUICE_RELEASE, sluiceBore } from '../map-events/sluice.js';
import { RADAR_SITES } from '../map-events/radar.js';
import { IRON_ARCH, IRON_BRIDGE } from '../conquest-bridge.js';

/** Authoring budgets, checked by tools/conquest-shapes-test.mjs (the pass itself does not stop at them). */
export const SHAPE_CAPS = Object.freeze({
  site: 5500,
  maps: Object.freeze({ frontier: 28000, redrock: 24000, fjord: 48000 }),
  distinct: 1800,
  siteByMap: Object.freeze({ frontier: 5500, redrock: 5500, fjord: 7500 }),
  distinctByMap: Object.freeze({ frontier: 1800, redrock: 1800, fjord: 1850 }),
});

/** Per-map authoring shape caps (uniform helper matching tools/conquest-shapes-test.mjs). */
export function shapeCapsFor(mapId) {
  return {
    map: SHAPE_CAPS.maps[mapId] ?? SHAPE_CAPS.maps.frontier,
    site: SHAPE_CAPS.siteByMap[mapId] ?? SHAPE_CAPS.site,
    distinct: SHAPE_CAPS.distinctByMap[mapId] ?? SHAPE_CAPS.distinct,
  };
}

/** Ground, rock, water beds and trees: never shaped, wherever they are. */
const NATURAL = new Set([
  BEDROCK, GRASS, DIRT, SAND, BB_SAND, LEAVES, DUST_ROCK, MUD, GRAVEL, MC_CLAY, MC_GRAVEL, MEADOW, DRY_GRASS,
  PINE_NEEDLES, PINE_LEAVES, WOOD, MC_LOG, BIRCH_LOG, MC_CACTUS,
]);
/** Also ground when at or below the terrain's top voxel of the column. */
const NATURAL_IN_GROUND = new Set([STONE, DUST_SANDSTONE, DUST_FLOOR, FIELD_WHEAT, SCORCHED_EARTH, MC_COBBLE, MC_MOSSY]);
/** Paving and floors when they are the terrain's top voxel itself. */
const PAVING = new Set([CONCRETE, ASPHALT, PALE, PLANK, COBBLE_WALL]);

const FACES = Object.freeze([[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]);
const SIDES = Object.freeze([[1, 0], [-1, 0], [0, 1], [0, -1]]);
/** Ground hull and boat pads: reserved radius by vehicle type; aircraft need more. */
const PAD_RADIUS = Object.freeze({ tank: 4.5, aa: 4.5, artillery: 4.5, boat: 4.5, jeep: 3.5, jeep_at: 3.5 });
const AIR_PAD_RADIUS = 6;
/** The head column of Redrock's dish radar, up to its mount (public/js/fx/map-events/radar-head.js stands on it). */
const REDROCK_HEAD = Object.freeze({ x: 564, z: 249, y1: 45 });

const MAPS = Object.freeze({
  frontier: Object.freeze({ terrain: frontierTerrain, metadata: createFrontierMetadata, plateaus: FRONTIER_PLATEAUS, runways: FRONTIER_RUNWAYS }),
  redrock: Object.freeze({ terrain: redrockTerrain, metadata: createRedrockMetadata, plateaus: REDROCK_PLATEAUS, runways: REDROCK_RUNWAYS }),
  fjord: Object.freeze({ terrain: fjordTerrain, metadata: createFjordMetadata, plateaus: FJORD_PLATEAUS, runways: FJORD_RUNWAYS }),
  longwatch: Object.freeze({ terrain: longwatchTerrain, metadata: createLongwatchMetadata, plateaus: [], runways: [] }),
});

const box = (reason, x0, y0, z0, x1, y1, z1) => ({ reason, x0, y0, z0, x1, y1, z1 });

/**
 * Inclusive voxel boxes that stay full blocks: what play, vehicles, map events
 * or the client stand on or select by place.
 */
function protectedBoxes(mapId, map) {
  const out = [];
  const { conquest, ladders } = map.metadata();
  /** The floor voxel under a feet position and `up` voxels above it, `r` cells around. */
  const stand = (reason, p, r, down = 1, up = 0) => {
    const floor = Math.floor(p.y) - 1;
    out.push(box(reason, Math.floor(p.x - r), floor - down, Math.floor(p.z - r), Math.floor(p.x + r), floor + up, Math.floor(p.z + r)));
  };
  for (const f of conquest.flags) {
    for (const s of f.spawns) stand('spawn', s, 1);
    stand('flag', f, 1);
    if (f.cache) stand('cache', f.cache, 1);
  }
  for (const base of Object.values(conquest.bases)) for (const s of base.spawns) stand('spawn', s, 1);
  for (const v of conquest.vehicleSpawns) {
    const r = PAD_RADIUS[v.type] ?? AIR_PAD_RADIUS;
    const down = v.type === 'boat' ? 2 : 1;
    stand('pad', v, r, down, 5);
    if (Number.isFinite(v.altX)) stand('pad', { x: v.altX, y: Number.isFinite(v.altY) ? v.altY : v.y, z: v.altZ }, r, down, 5);
  }
  // Protect HQ plateau floors (apron, taxiways, motor pool, spawn court at y <= plateau.y),
  // runway strips + takeoff headroom, and helipad discs + rotor space while allowing HQ
  // airbase structures (hangars, towers, fuel farms, bunkers, sheds, AA pits, beacons) at
  // y > plateau.y to be shaped.
  const airTopY = mapId === 'fjord' ? 54 : 48;
  for (const p of map.plateaus) out.push(box('airfield', p.minX, 0, p.minZ, p.maxX, p.y, p.maxZ));
  for (const r of map.runways ?? []) {
    const rx0 = Math.floor(r.x - r.width / 2), rx1 = rx0 + r.width - 1;
    out.push(box('airfield', rx0 - 1, 0, r.z0, rx1 + 1, airTopY, r.z1 - 1));
  }
  for (const field of conquest.airfields ?? []) {
    for (const hp of field.helipads ?? []) {
      const cx = Math.floor(hp.x), cz = Math.floor(hp.z), hr = Math.ceil(hp.radius) + 1;
      out.push(box('airfield', cx - hr, 0, cz - hr, cx + hr, airTopY, cz + hr));
    }
  }
  if (mapId === 'fjord') {
    for (const w of conquest.waterways ?? []) {
      if (w.kind !== 'boat-lane') continue;
      for (const [wx, wy, wz] of w.points ?? []) {
        out.push(box('water', Math.floor(wx - 6), 0, Math.floor(wz - 6), Math.ceil(wx + 6), Math.ceil(wy), Math.ceil(wz + 6)));
      }
    }
  }
  // Ladder volumes with the posts and wall behind them, and the columns that carry them.
  for (const l of ladders) {
    out.push(box('ladder', Math.floor(l.minX), Math.floor(l.minY) - 1, Math.floor(l.minZ),
      Math.floor(l.maxX), Math.ceil(l.maxY), Math.floor(l.maxZ)));
    if (l.support) out.push(box('ladder', l.support.x, l.support.y0 - 1, l.support.z, l.support.x, l.support.y1 + 1, l.support.z));
  }
  for (const site of Object.values(RADAR_SITES)) {
    if (site.map !== mapId) continue;
    const x = Math.floor(site.mount.x), y = Math.floor(site.mount.y) - 1, z = Math.floor(site.mount.z);
    out.push(box('radar', x, y, z, x, y, z));
  }
  if (mapId === 'redrock') out.push(box('radar', REDROCK_HEAD.x, 1, REDROCK_HEAD.z, REDROCK_HEAD.x, REDROCK_HEAD.y1, REDROCK_HEAD.z));
  if (mapId === 'frontier') {
    // The Iron Bridge's bottom chord (the deck is protected with every bridge column).
    for (const z of IRON_ARCH.zs) out.push(box('bridge', IRON_ARCH.x0, IRON_BRIDGE.deckY + 1, z, IRON_ARCH.x1, IRON_BRIDGE.deckY + 1, z));
    for (const weir of SLUICES) {
      for (const bay of weir.bays) out.push(box('gate', bay.x0, 15, weir.gateZ, bay.x1, weir.shutTopY, weir.gateZ));
    }
  }
  return out;
}

/** Inclusive voxel boxes below the highest water a map event can raise there. */
function floodBoxes(mapId) {
  const out = [];
  if (mapId === 'redrock') {
    const { lake, canyon, gap } = DAM_TUNING.flood;
    const canyonTop = Math.ceil(canyon.final + canyon.slope * (canyon.z1 - canyon.z0)) - 1;
    out.push(box('flood', canyon.x0, 0, canyon.z0, canyon.x1, canyonTop, canyon.z1));
    out.push(box('flood', lake.x0, 0, lake.z0, lake.x1, lake.top - 1, lake.z1));
    // The breach through the crest: what stays under the sill is under water.
    out.push(box('flood', gap.x0, 0, gap.z0, gap.x1, gap.cutY - 1, gap.z1));
  }
  if (mapId === 'frontier') {
    for (const weir of SLUICES) {
      const { pond } = weir;
      out.push(box('flood', pond.x0, 0, pond.z0, pond.x1, pond.faceY - 1, pond.z1));
      // The release bore: rows along the reach, up to its crest over the water face.
      const rules = SLUICE_RELEASE.bore, bore = sluiceBore(weir, rules);
      const top = pond.faceY - 2 + Math.ceil(rules.crest);
      for (let d = 0; d <= rules.reachM; d++) {
        const z = bore.zAt(d), centre = bore.centre(z + 0.5);
        out.push(box('flood', Math.ceil(centre - rules.halfWidth - 0.5), 0, z, Math.floor(centre + rules.halfWidth - 0.5), top, z));
      }
    }
  }
  if (mapId === 'fjord') {
    // Keep underwater fjord channel & bridge abutment foundations below waterSurface=22 unshaped.
    const { conquest } = MAPS.fjord.metadata();
    for (const w of conquest.waterways ?? []) {
      if (w.kind !== 'boat-lane') continue;
      for (const [wx, , wz] of w.points ?? []) {
        out.push(box('flood', Math.floor(wx - 10), 0, Math.floor(wz - 8), Math.ceil(wx + 10), 22, Math.ceil(wz + 8)));
      }
    }
  }
  return out;
}

/** Boxes bucketed by 16 x 16 column: find(x, y, z) is the reason of the first box holding the cell, or null. */
function boxIndex(boxes) {
  const columns = new Map();
  for (const b of boxes) {
    for (let cz = b.z0 >> 4; cz <= b.z1 >> 4; cz++) {
      for (let cx = b.x0 >> 4; cx <= b.x1 >> 4; cx++) {
        const key = cz * 4096 + cx;
        let list = columns.get(key);
        if (!list) columns.set(key, list = []);
        list.push(b);
      }
    }
  }
  return (x, y, z) => {
    const list = columns.get((z >> 4) * 4096 + (x >> 4));
    if (list) {
      for (const b of list) if (x >= b.x0 && x <= b.x1 && y >= b.y0 && y <= b.y1 && z >= b.z0 && z <= b.z1) return b.reason;
    }
    return null;
  };
}

// Runtime chips share the author's fixed exclusions: protected pads/spawns/
// plateaus/runways/ladders/radars, flood zones, roads, fords, bridge decks,
// and riverbeds stay whole so infantry, vehicles, boats and flood sims agree.
// Non-smooth rock/cliffs/embankments and exposed sub-surface terrain may chip
// (smooth ground tops and shallow crater bowls are guarded in damage-surfaces.js).
export function battlefieldDamageProtection(mapId) {
  const map = MAPS[mapId];
  if (!map) return null;
  const held = boxIndex([...protectedBoxes(mapId, map), ...floodBoxes(mapId)]);
  const terrain = map.terrain();
  return (x, y, z) => {
    if (x < 0 || z < 0 || x >= terrain.sx || z >= terrain.sz) return true;
    const i = z * terrain.sx + x;
    const kind = terrain.kind[i];
    const bridge = kind === KIND.BRIDGE;
    if (bridge && y >= terrain.heights[i] - 1 && y <= terrain.heights[i]) return true;
    if ((terrain.water[i] > 0 || kind === KIND.RIVER) && y <= (bridge ? terrain.ground[i] : terrain.heights[i])) return true;
    if (!bridge && y <= terrain.heights[i] && (kind === KIND.FORD || kind === KIND.ROAD || terrain.roadIndex[i])) return true;
    return !!held(x, y, z);
  };
}

/** Natural rock that is built of the same material as walls: boulder tumbles and the two rock landmarks. */
function rockBoxes(mapId, features) {
  const out = [];
  if (mapId === 'fjord') {
    for (const f of features) {
      if (f.kind === 'cover' && (f.cover === 'boulders' || f.cover === 'boulder')) {
        out.push(box('rock', Math.floor(f.x - 3), 0, Math.floor(f.z - 3), Math.ceil(f.x + 3), 255, Math.ceil(f.z + 3)));
      }
    }
    return out;
  }
  if (mapId !== 'redrock') return out;
  for (const f of features) {
    if (f.kind === 'cover' && f.cover === 'boulders') out.push(box('rock', f.x - 3, 0, f.z - 3, f.x + 4, 255, f.z + 3));
  }
  for (const [id, rx, rz] of [['arch-rock', 15, 11], ['signal-butte', 7, 6]]) {
    const place = REDROCK_LOCATIONS.find((l) => l.id === id);
    if (place) out.push(box('rock', place.x - rx, 0, place.z - rz, place.x + rx, 255, place.z + rz));
  }
  return out;
}

/**
 * The writer the site modules and brushes use.
 *   get(x, y, z)        block id (AIR outside the map)
 *   solid(x, y, z)      whole-cell solidity (a shaped cell is solid)
 *   put(x, y, z, shape) shape the cell, keeping its block id; false when refused
 *                       (or when the shape is the full block it already is)
 *   count / distinct    cells shaped by this pass and distinct shapes among them
 *   refused             refused put calls
 * `blocks` is the world's own y/z/x voxel array, `features` the site kit's.
 * `mapId` 'frontier' or 'redrock' brings that map's terrain and protections;
 * any other id (a fixture) keeps the material, water and block rules only.
 */
export function createShapePass({ world, blocks, dimensions, mapId, features = [] }) {
  const { sx: SX, sy: SY, sz: SZ } = dimensions;
  const map = MAPS[mapId] ?? null;
  const owners = new Map(); // voxel index -> [site label, shape code]
  const codes = new Map(); // shape code -> cells using it
  const reasons = {};
  let refused = 0, label = '', rules = null;

  const inside = (x, y, z) => x >= 0 && y >= 0 && z >= 0 && x < SX && y < SY && z < SZ;
  const index = (x, y, z) => (y * SZ + z) * SX + x;
  const get = (x, y, z) => (inside(x, y, z) ? blocks[index(x, y, z)] : AIR);
  const solid = (x, y, z) => isSolidBlock(get(x, y, z));

  /** Built on first use, so a pass nobody writes through costs nothing. */
  const ruleSet = () => rules ??= map ? {
    terrain: map.terrain(),
    protect: boxIndex(protectedBoxes(mapId, map)),
    flood: boxIndex(floodBoxes(mapId)),
    rock: boxIndex(rockBoxes(mapId, features)),
  } : {};

  /** A date palm's trunk: up the (once leaning) tan column to its fronds. */
  function palmTrunk(x, y, z) {
    let leaned = false;
    for (let i = 0; i < 16; i++) {
      if (get(x, y + 1, z) !== DUST_WOOD) {
        const step = leaned ? null : SIDES.find(([dx, dz]) => get(x + dx, y + 1, z + dz) === DUST_WOOD);
        if (!step) return get(x, y + 1, z) === LEAVES;
        x += step[0];
        z += step[1];
        leaned = true;
      }
      y++;
    }
    return false;
  }

  /** Why the cell is landscape rather than something built, or null. */
  function natural(x, y, z, id) {
    if (NATURAL.has(id)) return 'natural';
    if (mapId === 'redrock' && id === DUST_WOOD && palmTrunk(x, y, z)) return 'natural';
    const { terrain, rock } = ruleSet();
    if (id === DUST_SANDSTONE) {
      if (rock?.(x, y, z) || (mapId === 'redrock' && FACES.some(([dx, dy, dz]) => get(x + dx, y + dy, z + dz) === DUST_ROCK))) return 'rock';
    }
    if (!terrain) return null;
    const i = z * SX + x, kind = terrain.kind[i];
    // A bridge column's ground is the bed under it; its heights are the deck.
    const top = kind === KIND.BRIDGE ? terrain.ground[i] : terrain.heights[i];
    if (y <= top && NATURAL_IN_GROUND.has(id)) return 'natural';
    if (y === top && PAVING.has(id)) return 'natural';
    if (y <= terrain.heights[i] && (kind === KIND.FORD || (terrain.roadIndex[i] && kind !== KIND.BRIDGE))) return 'road';
    if (kind === KIND.BRIDGE && y >= terrain.heights[i] - 1 && y <= terrain.heights[i]) return 'bridge';
    return null;
  }

  /** Why put would refuse, 'unchanged' for a full block staying one, or null. */
  function refusal(x, y, z, shape) {
    if (!Number.isInteger(x) || !Number.isInteger(y) || !Number.isInteger(z) || !inside(x, y, z) || y < 1) return 'outside';
    if (!shape?.cells || !shape.count) return 'empty';
    const id = blocks[index(x, y, z)];
    if (id === AIR || FLUID_BLOCKS.has(id) || !isSolidBlock(id)) return 'air';
    if (!shapeHasMaterial(shape, id)) return 'material';
    if (uniformMaterial(shape) === id) return owners.has(index(x, y, z)) ? null : 'unchanged';
    const ground = natural(x, y, z, id);
    if (ground) return ground;
    const { protect, flood } = ruleSet();
    const held = protect?.(x, y, z);
    if (held) return held;
    if (FACES.some(([dx, dy, dz]) => FLUID_BLOCKS.has(get(x + dx, y + dy, z + dz)))) return 'water';
    return flood?.(x, y, z) ?? null;
  }

  function release(i) {
    const owner = owners.get(i);
    if (!owner) return;
    owners.delete(i);
    const users = codes.get(owner[1]) - 1;
    if (users) codes.set(owner[1], users);
    else codes.delete(owner[1]);
  }

  function put(x, y, z, shape) {
    const why = refusal(x, y, z, shape);
    if (why) {
      if (why !== 'unchanged') {
        refused++;
        reasons[why] = (reasons[why] ?? 0) + 1;
      }
      return false;
    }
    const i = index(x, y, z), id = blocks[i];
    if (!world.setShape(x, y, z, shape, { id })) return false;
    release(i);
    if (uniformMaterial(shape) !== id) {
      owners.set(i, [label, shape.code]);
      codes.set(shape.code, (codes.get(shape.code) ?? 0) + 1);
    }
    return true;
  }

  return {
    mapId,
    dimensions,
    get,
    solid,
    put,
    refusal,
    reasons,
    get count() { return owners.size; },
    get distinct() { return codes.size; },
    get refused() { return refused; },
    /** Names the site whose puts follow. */
    startSite(name) { label = name; },
    /** [voxel index, site name] of every cell this pass shaped. */
    *cells() { for (const [i, [name]] of owners) yield [i, name]; },
  };
}

/**
 * Run the enabled site modules ([name, module] pairs) of one map over the
 * finished world, in order. A bare generator call (a world without setShape)
 * is left unshaped and returns null. The result is also kept as kit.shapes.
 */
export function runShapeSites({ world, blocks, dimensions, mapId, kit, sites }) {
  if (typeof world?.setShape !== 'function') return null;
  const pass = createShapePass({ world, blocks, dimensions, mapId, features: kit.features });
  const report = {};
  for (const [name, site] of sites) {
    const before = pass.refused;
    if (site.ENABLED) {
      pass.startSite(name);
      site.shapeSite(pass, kit);
    }
    report[name] = { enabled: !!site.ENABLED, box: site.BOX, refused: pass.refused - before, cells: [] };
  }
  for (const [i, name] of pass.cells()) report[name].cells.push(i);
  kit.shapes = { count: pass.count, distinct: pass.distinct, refused: pass.refused, reasons: pass.reasons, sites: report };
  return kit.shapes;
}
