// Ironfjord (`fjord`) deterministic world generator:
// Builds the 1024 x 112 x 1024 Nordic alpine glacial fjord from
// shared/world/fjord-terrain.js, then layers Koldvik & Skarvheim HQ airbases,
// the two perimeter fjord bridges, all 7 flag sites (A-G), all 6 non-flag
// tactical locations, boreal forests/glacier shelves, roadside markers,
// battlefield dressing, entrance stairs, road/reserved-cell reopening,
// curated LARGE_MAP_LIGHTS.fjord fixtures, and the 9-module 0.25 m shape pass.
//
// Generator code: never import worlddata.js or templates.js (import cycle).

import {
  AIR, ASPHALT, BB_SAND, BEDROCK, CONCRETE, DIRT, DUST_ROCK, DUST_SANDSTONE,
  MC_CLAY, MC_GLOWSTONE, MC_GRAVEL, MC_WATER, METAL, MUD, PALE, RUST, SAND, STONE,
} from '../blocks.js';
import { FJORD_PLAN } from '../fjord-plan.js';
import { fjordTerrain, FJORD_CROSSINGS, FJORD_CELL_KIND as KIND } from '../fjord-terrain.js';
import { createSiteKit, buildEntrances, mirroredKit, reopenRoads, reopenReserved } from './kit.js';
import { roadClearance } from './plan.js';
import { FJORD_HQ_LAYOUT, fjordReservedCells } from './layout.js';
import { buildAirfields } from '../frontier-sites/hq-airfield.js';
import { buildShipyard } from './shipyard.js';
import { buildVillage } from './village.js';
import { buildViaduct } from './viaduct.js';
import { buildCitadel } from './citadel.js';
import { buildHydro } from './hydro.js';
import { buildObservatory } from './observatory.js';
import { buildFoundry } from './foundry.js';
import { buildLocations } from './locations.js';
import { buildFjordFlora } from './flora.js';
import { buildFjordRoadside } from './roadside.js';
import { buildFjordDressing } from './dressing.js';
import { addMapLightFixtures } from '../large-map-lights.js';
import { runShapeSites } from '../shape-pass.js';
import { FJORD_SHAPE_SITES } from './shapes/index.js';

/**
 * Fill terrain columns layer by layer (Y -> Z -> X for cache locality).
 * Deep subsoil uses single-material STONE to keep V2/V4 RLE payloads lean.
 */
export function fillFjordTerrain(blocks, dimensions, terrain) {
  const { sx: SX, sy: SY, sz: SZ } = dimensions;
  const plane = SX * SZ;
  const { heights, ground, surface, kind, water } = terrain;
  blocks.fill(AIR);
  for (let y = 0; y < SY; y++) {
    const layer = y * plane;
    const band = ((y / 4) | 0) % 2 ? STONE : DUST_ROCK;
    for (let i = 0; i < plane; i++) {
      const k = kind[i];
      const top = k === KIND.BRIDGE ? ground[i] : heights[i];
      let m = AIR;
      if (y === 0) m = BEDROCK;
      else if (y < top - 4) m = STONE;
      else if (y < top) {
        const s = surface[i];
        if (k === KIND.CLIFF || s === STONE || s === DUST_ROCK) m = band;
        else if (s === MC_CLAY) m = MC_CLAY;
        else if (k === KIND.RIVER || k === KIND.BRIDGE) m = STONE;
        else if (s === SAND || s === BB_SAND) m = y >= top - 2 ? s : DIRT;
        else m = DIRT;
      } else if (y === top) {
        if (k === KIND.RIVER || k === KIND.BRIDGE) m = top <= 16 ? MC_GRAVEL : MUD;
        else m = surface[i];
      } else if (water[i] && y <= water[i]) {
        m = MC_WATER;
      }
      if (m !== AIR) blocks[layer + i] = m;
    }
  }
}

/**
 * Build the two perimeter fjord bridges (`north-bridge` at z=106 and
 * `south-bridge` at z=918), which sit outside all 15 SITE_BOXES.
 * Uses grounded granite ashlar abutments + twin channel piers spaced <= 18 m
 * (max horizontal hop 9 <= METAL span 10 -> 0 structural pins) with a clear
 * 17 m wide x 8 m tall (y 23..30) navigation arch over the boat lane at x=512.
 */
export function buildPerimeterBridges(kit) {
  const bridges = FJORD_CROSSINGS.filter(c => c.id === 'north-bridge' || c.id === 'south-bridge');
  for (const c of bridges) {
    const x0 = Math.floor(c.x - c.halfSpan);      // 488
    const x1 = Math.ceil(c.x + c.halfSpan) - 1;   // 535
    const z0 = Math.floor(c.z - c.width / 2);     // 102 / 914
    const z1 = Math.ceil(c.z + c.width / 2) - 1;  // 109 / 921
    const y = c.deckY;                            // 32

    // 1. Grounded granite ashlar bank abutments on both fjord shores (x <= 494 & x >= 530).
    for (let x = x0 - 2; x <= x1 + 2; x++) {
      if (x > 494 && x < 530) continue;
      for (let z = z0 - 1; z <= z1 + 1; z++) {
        const bed = kit.bed(x, z);
        kit.box(x, bed + 1, z, x, y - 1, z, DUST_SANDSTONE);
      }
    }
    // 2. Twin channel piers at x=503 & x=521 (17 m clear central arch x=504..520 for patrol boats;
    //    max hop from grounded piers/abutments is 9 <= METAL structural span 10 -> 0 pins).
    for (const px of [503, 521]) {
      for (let z = z0 - 1; z <= z1 + 1; z++) {
        const bed = kit.bed(px, z);
        kit.box(px, bed + 1, z, px, y - 1, z, z === z0 - 1 || z === z1 + 1 ? DUST_SANDSTONE : METAL);
      }
      // Subtle cutwater noses facing the fjord flow
      const nBed = kit.bed(px, z0 - 2), sBed = kit.bed(px, z1 + 2);
      kit.box(px, nBed + 1, z0 - 2, px, 25, z0 - 2, DUST_SANDSTONE);
      kit.box(px, sBed + 1, z1 + 2, px, 25, z1 + 2, DUST_SANDSTONE);
    }
    // 3. Heavy steel girder under-deck (y-1) + drivable asphalt roadway deck (y) + granite curbs.
    kit.box(x0 - 2, y - 1, z0 - 1, x1 + 2, y - 1, z1 + 1, METAL);
    kit.box(x0 - 2, y, z0, x1 + 2, y, z1, ASPHALT);
    kit.box(x0 - 2, y, z0 - 1, x1 + 2, y, z0 - 1, CONCRETE);
    kit.box(x0 - 2, y, z1 + 1, x1 + 2, y, z1 + 1, CONCRETE);
    // 4. Armored parapets along outer edges + steel bridge lamp posts over the piers.
    kit.box(x0 - 2, y + 1, z0 - 1, x1 + 2, y + 1, z0 - 1, DUST_SANDSTONE);
    kit.box(x0 - 2, y + 1, z1 + 1, x1 + 2, y + 1, z1 + 1, DUST_SANDSTONE);
    for (const px of [494, 503, 521, 530]) {
      for (const pz of [z0 - 1, z1 + 1]) {
        kit.box(px, y + 2, pz, px, y + 4, pz, px === 503 || px === 521 ? METAL : RUST);
        if (px === 503 || px === 521) kit.set(px, y + 5, pz, MC_GLOWSTONE);
      }
    }
    kit.feature('bridge', { id: c.id, minX: x0, maxX: x1, minZ: z0, maxZ: z1, deckY: y });
  }
}

/**
 * Structurally reinforce both Ironfjord HQ airbases after `buildAirfields`
 * so `SupportField` reports 0 pins on Koldvik & Skarvheim without modifying
 * the shared Frontier/Redrock `hq-airfield.js` geometry.
 */
function reinforceOneHq(k, layout, y) {
  const h = layout.hangar;
  const eave = y + 8, span = h.maxZ - h.minZ;
  const archTop = z => eave + Math.round(6 * Math.sin(Math.PI * (z - h.minZ) / span));
  // Interior steel portal trusses aligned with the exterior 6 m roof ribs (14 m clear central bay)
  for (let x = h.minX; x <= h.maxX; x += 6) {
    for (const pz of [h.minZ + 10, h.maxZ - 10]) k.box(x, y + 1, pz, x, archTop(pz), pz, METAL);
    for (let z = h.minZ + 10; z <= h.maxZ - 10; z++) {
      const top = archTop(z), prev = archTop(Math.max(h.minZ + 10, z - 1));
      k.box(x, Math.min(prev, top) - 1, z, x, Math.max(prev, top) - 1, z, METAL);
    }
  }
  // Longitudinal steel ridge purlins tying the portal trusses to the east gable
  for (const pz of [h.minZ + 14, h.minZ + 17, h.minZ + 20]) {
    k.box(h.minX, archTop(pz) - 1, pz, h.maxX, archTop(pz) - 1, pz, METAL);
  }
  // Grounded west gable portal header & vertical truss struts
  k.box(h.minX, y + 1, h.minZ, h.minX, eave + 6, h.minZ, METAL);
  k.box(h.minX, y + 1, h.maxZ, h.minX, eave + 6, h.maxZ, METAL);
  k.box(h.minX, eave + 6, h.minZ, h.minX, eave + 6, h.maxZ, METAL);
  for (let z = h.minZ + 3; z < h.maxZ; z += 3) k.box(h.minX, archTop(z), z, h.minX, eave + 6, z, METAL);

  // Control tower: clear floating doorway glass pane, brace plank decks with steel joists, lintel over west hatch
  const t = layout.tower, mz = (t.minZ + t.maxZ) >> 1;
  k.set(t.maxX, y + 2, mz, AIR);
  for (const fy of [y + 4, y + 8]) k.box(t.minX + 3, fy, t.minZ + 1, t.minX + 3, fy, t.maxZ - 1, METAL);
  k.box(t.minX + 3, y + 1, t.minZ + 1, t.minX + 3, y + 12, t.minZ + 1, METAL);
  k.box(t.minX + 3, y + 1, t.maxZ - 1, t.minX + 3, y + 12, t.maxZ - 1, METAL);
  k.set(t.minX, y + 15, mz, METAL);

  // AA pits: 6-connected steel breech steps under the twin angled barrels
  for (const p of layout.aa) {
    for (let s = 1; s <= 3; s++) {
      k.set(p.x + s - 1, y + 2 + s, p.z - (s - 1), METAL);
      k.set(p.x + s,     y + 2 + s, p.z - (s - 1), METAL);
      k.set(p.x + s + 1, y + 2 + s, p.z - (s - 1), METAL);
    }
  }
  // Windsock: 6-connected pennant within ACCENT/PALE horizontal span (4 voxels from steel mast)
  if (layout.windsock) {
    const ws = layout.windsock;
    k.set(ws.x + 3, y + 9, ws.z, PALE);
    k.set(ws.x + 5, y + 7, ws.z, AIR);
  }
}

export function reinforceAirfields(kit, layout = FJORD_HQ_LAYOUT, plateauY = FJORD_PLAN.heights.hqPlateau) {
  reinforceOneHq(kit, layout, plateauY);
  reinforceOneHq(mirroredKit(kit), layout, plateauY);
}

/**
 * Build the complete Ironfjord world into `blocks` (y/z/x order).
 * `heights` receives the top-solid terrain height map.
 */
export function generateFjordInto(world, blocks, heights) {
  const dimensions = world.dimensions;
  const terrain = fjordTerrain();
  fillFjordTerrain(blocks, dimensions, terrain);
  const kit = createSiteKit({
    blocks,
    dimensions,
    terrain,
    roadClearance,
    waterSurface: FJORD_PLAN.river.surfaceY,
  });

  // 1. Both HQ alpine airbases (Koldvik Alpha & Skarvheim Bravo, y=42, 328 m runways).
  buildAirfields(kit, { layout: FJORD_HQ_LAYOUT, plateauY: FJORD_PLAN.heights.hqPlateau });
  reinforceAirfields(kit, FJORD_HQ_LAYOUT, FJORD_PLAN.heights.hqPlateau);
  // 2. Perimeter northern & southern fjord loop bridges.
  buildPerimeterBridges(kit);
  // 3. All 7 flag sites (A-G).
  buildShipyard(kit);
  buildVillage(kit);
  buildViaduct(kit);
  buildCitadel(kit);
  buildHydro(kit);
  buildObservatory(kit);
  buildFoundry(kit);
  // 4. All 6 intermediate tactical locations.
  buildLocations(kit);
  // 5. Boreal forests, boulder fields, glacier shelves, roadside poles & mid-lane dressing.
  kit.flora = buildFjordFlora(kit);
  kit.roadside = buildFjordRoadside(kit);
  kit.dressing = buildFjordDressing(kit);
  // 6. Auto-stairs at elevated doorways, road headroom, and spawn/pad reservations.
  buildEntrances(kit);
  reopenRoads(kit, 5);
  reopenReserved(kit, [...fjordReservedCells(), ...kit.reserved]);
  // 7. Curated emissive light fixtures (LARGE_MAP_LIGHTS.fjord).
  if (typeof world?.setBlock === 'function' && typeof world?.getBlock === 'function') addMapLightFixtures(world, 'fjord');
  // 8. 9-module replace-only 0.25 m micro-shape pass (7 flags + locations + airfields).
  runShapeSites({ world, blocks, dimensions, mapId: 'fjord', kit, sites: FJORD_SHAPE_SITES });

  if (heights) heights.set(terrain.heights);
  return kit;
}
