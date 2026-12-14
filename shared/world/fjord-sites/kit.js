// High-detail Nordic Alpine & Industrial construction kit for Ironfjord (`fjord`,
// 1024 x 112 x 1024). Extends the Frontier site-kit contract with grounded,
// structurally-verified architectural primitives (multi-storey Nordic buildings
// with skylight/lamp lighting & stairs, reinforced coastal bunkers, harbor
// quays/piers, lattice scaffolds, silos, steep alpine roofs & snowdrifts) so
// Wave 2B site builders can achieve a major detail leap with zero structural
// creaks and clean VoxelLightVolume occlusion.
//
// Generator code: import block IDs ONLY from `../blocks.js` (never
// `worlddata.js` or `templates.js`, which would form an import cycle).

import {
  AIR, BEDROCK, GRASS, DIRT, STONE, SAND, BB_SAND, WOOD, LEAVES, CONCRETE, METAL, ACCENT, PLANK, GLASS, PALE,
  RUST, BRICK, YELLOW_SIDING, TEAL_SIDING, ASPHALT, ROOF, BUS_YELLOW, TRUCK_RED, DUST_SANDSTONE,
  DUST_PLASTER, DUST_ROCK, DUST_FLOOR, DUST_TRIM, DUST_TILE, DUST_CRATE, DUST_WOOD, BARRICADE,
  MOLTEN, ROOFLIGHT, BAILEY_TURF, BAILEY_STRAW, BAILEY_EARTH, BAILEY_GRAVEL,
  MEADOW, DRY_GRASS, FIELD_WHEAT, MUD, SCORCHED_EARTH, GRAVEL, PINE_NEEDLES, PINE_LEAVES,
  BIRCH_LOG, WHITE_PLASTER, TERRACOTTA_ROOF, COBBLE_WALL, TIMBER, CORRUGATED_STEEL, SOOT_BRICK,
  MC_COBBLE, MC_MOSSY, MC_CLAY, MC_GRAVEL, MC_LOG, MC_GLOWSTONE, MC_WATER,
  isSolidBlock, STRUCTURE_CLASS,
} from '../blocks.js';

const clampInt = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

/**
 * Semantic material defaults aligned 1:1 with `MAP_SURFACES.fjord` (atlas.js).
 * Callers may override any material per building/prop; centralizing defaults
 * keeps all 7 flag sites and 6 intermediate places visually cohesive.
 */
export const FJORD_PALETTE = Object.freeze({
  // Natural alpine terrain, snow & ice (all in FAR_GROUND_IDS)
  snow: SAND,                 // Alpine snow / snowdrifts (organic drifts, matches outer apron)
  frostSnow: BB_SAND,         // Wind-packed frost snow / coastal slush-snow banks
  ice: MC_CLAY,               // Glacial blue ice (ice shelves, seracs, frozen tongues; HP 120)
  granite: STONE,             // Cold Nordic alpine granite (auto-snow-capped tops y >= 46)
  slateRock: DUST_ROCK,       // Dark wet fjord gneiss / slate cliff (auto-snow-capped y >= 44)
  tundra: MEADOW,             // Sub-alpine moss & frosted tundra (y 25..38; short grass tufts)
  frostGrass: DRY_GRASS,      // Frosted upland heather & sedge (y 30..44)
  gravel: GRAVEL,             // Cold glacial scree / crushed slate road
  dirt: DIRT,                 // Frozen alpine peat / permafrost
  mud: MUD,                   // Dark wet fjord silt / shoreline slush
  pineFloor: PINE_NEEDLES,    // Frost-dusted pine needle floor under conifer groves
  pineLeaves: PINE_LEAVES,    // Snow-dusted boreal spruce/pine crowns (3D snow tufts in foliage.js)
  birchLeaves: LEAVES,        // Frosted alpine birch / dwarf shrub crowns
  scorch: SCORCHED_EARTH,     // Blast craters & wreck scorch marks

  // Architecture & masonry
  concrete: CONCRETE,         // Frost-weathered naval/bunker concrete (4 m slab joints & lift seams)
  concreteLight: PALE,        // Arctic trim concrete / runway (y=42) & quay (y<=27) stripes
  asphalt: ASPHALT,           // Frost-cracked arctic tarmac (highways, viaduct deck, runways)
  plaster: WHITE_PLASTER,     // Crisp arctic chalk-white plaster (Nordic lodges, Observatory shell)
  ochreWall: DUST_PLASTER,    // Nordic mustard-ochre cladding/plaster (harbor & village variety)
  warmPlaster: DUST_PLASTER,  // Alias for ochreWall
  cobble: COBBLE_WALL,        // Cold dry-laid granite stonework (plinths, retaining walls, footings)
  ashlar: DUST_SANDSTONE,     // Dressed pale Nordic granite ashlar (Citadel, Viaduct, Hydro piers)
  quoin: DUST_SANDSTONE,      // Dressed granite corner quoins, sills & lintels (matches dress-mesh.js)
  brick: BRICK,               // Cold-weathered northern clinker brick
  sootBrick: SOOT_BRICK,      // Foundry / industrial soot brick
  slateRoof: ROOF,            // Norwegian dark slate shingles (snow-frosted tops; R1 ROOF_IDS)
  copperRoof: TERRACOTTA_ROOF,// Standing-seam patinated arctic copper/zinc (verdigris; R1 ROOF_IDS)
  tileRoof: TERRACOTTA_ROOF,  // Alias for copperRoof
  corrugated: CORRUGATED_STEEL, // Galvanised sheet + pale QUAY_SOFFIT underside (R1 ROOF_IDS)

  // Timber & steelwork
  timber: TIMBER,             // Dark tarred Nordic stave timber (beams, mountain lodges)
  faluRed: DUST_WOOD,         // Nordic Falu-red painted timber (classic rorbu fishing lodges)
  plank: PLANK,               // Warm blonde Nordic spruce planks (piers, walkways, interiors)
  spruceLog: WOOD,            // Spruce bark trunks (chamfered in foliage.js for fjord)
  birchLog: BIRCH_LOG,        // White Nordic birch trunks (chamfered in foliage.js for fjord)
  log: WOOD,                  // Alias for spruceLog
  steel: METAL,               // Heavy structural steel (grenade-proof, span 10)
  rust: RUST,                 // Weathered bracing, catwalks, industrial piping
  hazard: ACCENT,             // High-visibility arctic safety orange / trim
  navalBlue: TEAL_SIDING,     // Fjord naval-blue siding & shipping containers
  arcticOchre: YELLOW_SIDING, // Arctic ochre siding & shipping containers
  paintRed: TRUCK_RED,        // Heavy red steel / vehicle hull paint
  paintYellow: BUS_YELLOW,    // Industrial crane / heavy machinery yellow
  paintTeal: TEAL_SIDING,     // Alias for navalBlue
  paintOchre: YELLOW_SIDING,  // Alias for arcticOchre

  // Fortification, glazing & lighting
  sandbag: BARRICADE,         // Olive sandbag parapets & shutters (rockets breach, frags don't)
  glass: GLASS,               // Breakable recessed glazing (checkWindow-safe)
  skylight: ROOFLIGHT,        // Solid roof sheet letting sky/sun light through + backlit underside
  lamp: MC_GLOWSTONE,         // Solid level-15 warm voxel light & HDR emissive
  molten: MOLTEN,             // Solid level-8 lava-hue glow for foundry hearths/crucibles
  crate: DUST_CRATE,          // Wooden cargo crates
  water: MC_WATER,            // Glacial fjord water
});

/** Terrain cell kinds shared across Conquest terrain builders (matches FRONTIER_CELL_KIND / FJORD_CELL_KIND). */
export const FJORD_CELL_KIND = Object.freeze({
  GROUND: 0,
  RIVER: 1,
  FORD: 2,
  BRIDGE: 3,
  ROAD: 4,
  PAD: 5,
  PLATEAU: 6,
  CLIFF: 7,
});

/** Safe structural horizontal span per block ID (with margin below STRUCTURE_MATERIALS.span). */
const SAFE_SPAN = Object.freeze({
  glass: 0,
  thin: 2,
  wood: 3,
  foliage: 3,
  masonry: 5,
  heavy: 8,
});

function safeSpanOf(blockId) {
  const cls = STRUCTURE_CLASS[blockId] ?? 'masonry';
  return SAFE_SPAN[cls] ?? 5;
}

// --------------------------------------------------------------- core site kit

/**
 * Create a voxel construction kit over the y/z/x `blocks` array.
 * Fully API-compatible with `frontier-sites/kit.js` plus fjord-specific queries
 * (`bed`, `waterAt`, `isWater`, `isRoad`, `cylinderAlongZ`, `recordLight`, `recordSign`).
 *
 * @param {{ blocks: Uint8Array, dimensions: { sx: number, sy: number, sz: number }, terrain: object,
 *           roadClearance?: (x: number, z: number) => number, waterSurface?: number }} options
 */
export function createSiteKit({ blocks, dimensions, terrain, roadClearance = null, waterSurface = 22 }) {
  const { sx: SX, sy: SY, sz: SZ } = dimensions;
  const stats = { writes: 0, boxes: 0 };
  const features = [];
  const reserved = [];
  const lights = [];
  const signs = [];
  const index = (x, y, z) => (y * SZ + z) * SX + x;
  const inside = (x, y, z) => x >= 0 && y >= 0 && z >= 0 && x < SX && y < SY && z < SZ;
  const colIndex = (x, z) => clampInt(Math.floor(z), 0, SZ - 1) * SX + clampInt(Math.floor(x), 0, SX - 1);

  const kit = {
    SX, SY, SZ, stats, features, reserved, lights, signs, terrain, waterSurface,

    get(x, y, z) { return inside(x, y, z) ? blocks[index(x, y, z)] : AIR; },
    solid(x, y, z) { return isSolidBlock(this.get(x, y, z)); },
    set(x, y, z, m) {
      if (!inside(x, y, z)) return;
      blocks[index(x, y, z)] = m;
      stats.writes++;
    },

    /** Inclusive axis-aligned box, clipped to the world. */
    box(x0, y0, z0, x1, y1, z1, m) {
      const ax = clampInt(Math.min(x0, x1), 0, SX - 1), bx = clampInt(Math.max(x0, x1), 0, SX - 1);
      const ay = clampInt(Math.min(y0, y1), 0, SY - 1), by = clampInt(Math.max(y0, y1), 0, SY - 1);
      const az = clampInt(Math.min(z0, z1), 0, SZ - 1), bz = clampInt(Math.max(z0, z1), 0, SZ - 1);
      if (Math.max(x0, x1) < 0 || Math.min(x0, x1) >= SX || Math.max(z0, z1) < 0 || Math.min(z0, z1) >= SZ
        || Math.max(y0, y1) < 0 || Math.min(y0, y1) >= SY) return;
      stats.boxes++;
      for (let y = ay; y <= by; y++) {
        for (let z = az; z <= bz; z++) {
          const row = index(0, y, z);
          blocks.fill(m, row + ax, row + bx + 1);
        }
      }
      stats.writes += (bx - ax + 1) * (by - ay + 1) * (bz - az + 1);
    },

    /** Box that only replaces air or water, never authored solids. */
    fillAir(x0, y0, z0, x1, y1, z1, m) {
      const ax = Math.min(x0, x1), bx = Math.max(x0, x1);
      const ay = Math.min(y0, y1), by = Math.max(y0, y1);
      const az = Math.min(z0, z1), bz = Math.max(z0, z1);
      for (let y = ay; y <= by; y++) {
        for (let z = az; z <= bz; z++) {
          for (let x = ax; x <= bx; x++) {
            const b = this.get(x, y, z);
            if ((b === AIR || b === MC_WATER) && inside(x, y, z)) this.set(x, y, z, m);
          }
        }
      }
    },

    /** Box that only replaces strict AIR (preserves both water and solids). */
    fillStrictAir(x0, y0, z0, x1, y1, z1, m) {
      const ax = Math.min(x0, x1), bx = Math.max(x0, x1);
      const ay = Math.min(y0, y1), by = Math.max(y0, y1);
      const az = Math.min(z0, z1), bz = Math.max(z0, z1);
      for (let y = ay; y <= by; y++) {
        for (let z = az; z <= bz; z++) {
          for (let x = ax; x <= bx; x++) {
            if (this.get(x, y, z) === AIR && inside(x, y, z)) this.set(x, y, z, m);
          }
        }
      }
    },

    clear(x0, y0, z0, x1, y1, z1) { this.box(x0, y0, z0, x1, y1, z1, AIR); },

    /** Terrain top voxel y of a column (before set pieces; deck height on bridges). */
    top(x, z) { return terrain.heights[colIndex(x, z)]; },

    /** Underlying bed/ground height (returns fjord bed even on bridge columns). */
    bed(x, z) {
      const i = colIndex(x, z);
      return terrain.ground ? terrain.ground[i] : terrain.heights[i];
    },

    /** Water top voxel y at column (x, z), or 0 when dry. */
    waterAt(x, z) { return terrain.water ? terrain.water[colIndex(x, z)] : 0; },

    /** True when column (x, z) holds fjord water. */
    isWater(x, z) { return this.waterAt(x, z) > 0; },

    /** True when column (x, z) lies on or within `margin` cells of a road. */
    isRoad(x, z, margin = 0) {
      if (roadClearance) return roadClearance(x + 0.5, z + 0.5) < margin;
      if (!terrain.roadIndex) return false;
      const r = Math.ceil(Math.max(0, margin));
      const cx = Math.floor(x), cz = Math.floor(z);
      for (let dz = -r; dz <= r; dz++) {
        for (let dx = -r; dx <= r; dx++) {
          if (dx * dx + dz * dz > r * r) continue;
          if (terrain.roadIndex[colIndex(cx + dx, cz + dz)]) return true;
        }
      }
      return false;
    },

    /** Highest current solid voxel of a column (after set pieces). */
    surface(x, z) {
      for (let y = SY - 1; y > 0; y--) if (this.solid(x, y, z)) return y;
      return 0;
    },

    maxTop(x0, z0, x1, z1) {
      let m = -1;
      for (let z = Math.min(z0, z1); z <= Math.max(z0, z1); z++) {
        for (let x = Math.min(x0, x1); x <= Math.max(x0, x1); x++) m = Math.max(m, this.top(x, z));
      }
      return m;
    },

    minTop(x0, z0, x1, z1) {
      let m = Infinity;
      for (let z = Math.min(z0, z1); z <= Math.max(z0, z1); z++) {
        for (let x = Math.min(x0, x1); x <= Math.max(x0, x1); x++) m = Math.min(m, this.top(x, z));
      }
      return m;
    },

    /** Level slab at y: solid fill from each column's ground/bed up to y, clearing terrain above y. */
    foundation(x0, z0, x1, z1, y, m, under = m, clearAbove = 0) {
      const ax = Math.min(x0, x1), bx = Math.max(x0, x1);
      const az = Math.min(z0, z1), bz = Math.max(z0, z1);
      for (let z = az; z <= bz; z++) {
        for (let x = ax; x <= bx; x++) {
          const g = Math.min(this.top(x, z), this.bed(x, z));
          if (g < y) this.box(x, g + 1, z, x, y - 1, z, under);
          const topNow = this.top(x, z);
          if (topNow > y) this.box(x, y + 1, z, x, topNow, z, AIR);
          this.set(x, y, z, m);
          if (clearAbove > 0) this.box(x, y + 1, z, x, y + clearAbove, z, AIR);
        }
      }
    },

    /** Paint a column's terrain top voxel with another material. */
    paint(x, z, m) { this.set(x, this.top(x, z), z, m); },
    paintRect(x0, z0, x1, z1, m) {
      for (let z = Math.min(z0, z1); z <= Math.max(z0, z1); z++) {
        for (let x = Math.min(x0, x1); x <= Math.max(x0, x1); x++) this.paint(x, z, m);
      }
    },

    /** Vertical cylinder; hollow keeps a one-voxel wall. */
    cylinder(cx, cz, r, y0, y1, m, hollow = false) {
      const r2 = r * r, inner = Math.max(0, r - 1.1) ** 2;
      for (let z = Math.floor(cz - r); z <= Math.ceil(cz + r); z++) {
        for (let x = Math.floor(cx - r); x <= Math.ceil(cx + r); x++) {
          const d2 = (x + 0.5 - cx) ** 2 + (z + 0.5 - cz) ** 2;
          if (d2 > r2 || (hollow && d2 < inner)) continue;
          this.box(x, y0, z, x, y1, z, m);
        }
      }
    },

    /** Horizontal cylinder disk in the y/z plane at column x. */
    cylinderAlongX(x, cy, cz, r, m) {
      const r2 = r * r;
      for (let y = Math.floor(cy - r); y <= Math.ceil(cy + r); y++) {
        for (let z = Math.floor(cz - r); z <= Math.ceil(cz + r); z++) {
          if ((y + 0.5 - cy) ** 2 + (z + 0.5 - cz) ** 2 <= r2) this.set(x, y, z, m);
        }
      }
    },

    /** Horizontal cylinder disk in the x/y plane at column z. */
    cylinderAlongZ(z, cx, cy, r, m) {
      const r2 = r * r;
      for (let y = Math.floor(cy - r); y <= Math.ceil(cy + r); y++) {
        for (let x = Math.floor(cx - r); x <= Math.ceil(cx + r); x++) {
          if ((x + 0.5 - cx) ** 2 + (y + 0.5 - cy) ** 2 <= r2) this.set(x, y, z, m);
        }
      }
    },

    /** One horizontal disk layer that only fills air/water. */
    cylinderLayer(cx, cz, r, y, m) {
      const r2 = r * r;
      for (let z = Math.floor(cz - r); z <= Math.ceil(cz + r); z++) {
        for (let x = Math.floor(cx - r); x <= Math.ceil(cx + r); x++) {
          if ((x + 0.5 - cx) ** 2 + (z + 0.5 - cz) ** 2 > r2) continue;
          if (!this.solid(x, y, z)) this.set(x, y, z, m);
        }
      }
    },

    /** Ellipsoid of material; onlyAir keeps existing solids. */
    ellipsoid(cx, cy, cz, rx, ry, rz, m, onlyAir = false) {
      for (let y = Math.floor(cy - ry); y <= Math.ceil(cy + ry); y++) {
        for (let z = Math.floor(cz - rz); z <= Math.ceil(cz + rz); z++) {
          for (let x = Math.floor(cx - rx); x <= Math.ceil(cx + rx); x++) {
            const q = ((x + 0.5 - cx) / rx) ** 2 + ((y + 0.5 - cy) / ry) ** 2 + ((z + 0.5 - cz) / rz) ** 2;
            if (q > 1) continue;
            if (onlyAir && this.solid(x, y, z)) continue;
            this.set(x, y, z, m);
          }
        }
      }
    },

    /** Straight voxel line between two points with optional square thickness. */
    line(ax, ay, az, bx, by, bz, m, thick = 0) {
      const n = Math.max(1, Math.ceil(Math.max(Math.abs(bx - ax), Math.abs(by - ay), Math.abs(bz - az))));
      for (let i = 0; i <= n; i++) {
        const t = i / n;
        const x = Math.round(ax + (bx - ax) * t);
        const y = Math.round(ay + (by - ay) * t);
        const z = Math.round(az + (bz - az) * t);
        if (thick) this.box(x - thick, y - thick, z - thick, x + thick, y + thick, z + thick, m);
        else this.set(x, y, z, m);
      }
    },

    /** 6-connected (face-sharing) voxel line so diagonal struts & booms stay 100% structurally linked. */
    orthoLine(ax, ay, az, bx, by, bz, m) {
      let cx = Math.round(ax), cy = Math.round(ay), cz = Math.round(az);
      const tx = Math.round(bx), ty = Math.round(by), tz = Math.round(bz);
      const n = Math.max(1, Math.max(Math.abs(tx - cx), Math.abs(ty - cy), Math.abs(tz - cz)));
      this.set(cx, cy, cz, m);
      for (let i = 1; i <= n; i++) {
        const t = i / n;
        const nx = Math.round(ax + (bx - ax) * t);
        const ny = Math.round(ay + (by - ay) * t);
        const nz = Math.round(az + (bz - az) * t);
        // Step one axis at a time so consecutive cells always share a face
        while (cx !== nx) { cx += Math.sign(nx - cx); this.set(cx, cy, cz, m); }
        while (cy !== ny) { cy += Math.sign(ny - cy); this.set(cx, cy, cz, m); }
        while (cz !== nz) { cz += Math.sign(nz - cz); this.set(cx, cy, cz, m); }
      }
    },

    /**
     * Stepped 1:1 gable roof over [x0..x1] x [z0..z1] starting at eave height y.
     * Places grounded interior rafter ribs every `trussEvery` cells (strictly
     * underneath the slope) so long roofs stay 100% structurally supported while
     * keeping roofPitch + mesh-pieces/roofs.js compatibility!
     */
    gableRoof(x0, z0, x1, z1, y, axis, m, gable = null, { trussMat = null, trussEvery = 5 } = {}) {
      const ax = Math.min(x0, x1), bx = Math.max(x0, x1);
      const az = Math.min(z0, z1), bz = Math.max(z0, z1);
      const span = axis === 'x' ? bz - az : bx - ax;
      const courses = Math.ceil((span + 1) / 2);
      const rafter = trussMat ?? gable ?? m;
      for (let c = 0; c < courses; c++) {
        const yy = y + c;
        if (axis === 'x') {
          this.box(ax, yy, az + c, bx, yy, az + c, m);
          this.box(ax, yy, bz - c, bx, yy, bz - c, m);
          if (c > 0) {
            if (gable && az + c + 1 <= bz - c - 1) {
              this.box(ax + 1, yy, az + c + 1, ax + 1, yy, bz - c - 1, gable);
              this.box(bx - 1, yy, az + c + 1, bx - 1, yy, bz - c - 1, gable);
            }
            // Grounded internal rafter walls under the slope at every truss station
            for (let tx = ax + trussEvery; tx < bx - 1; tx += trussEvery) {
              this.box(tx, y, az + c, tx, yy - 1, az + c, rafter);
              this.box(tx, y, bz - c, tx, yy - 1, bz - c, rafter);
            }
          }
        } else {
          this.box(ax + c, yy, az, ax + c, yy, bz, m);
          this.box(bx - c, yy, az, bx - c, yy, bz, m);
          if (c > 0) {
            if (gable && ax + c + 1 <= bx - c - 1) {
              this.box(ax + c + 1, yy, az + 1, bx - c - 1, yy, az + 1, gable);
              this.box(ax + c + 1, yy, bz - 1, bx - c - 1, yy, bz - 1, gable);
            }
            for (let tz = az + trussEvery; tz < bz - 1; tz += trussEvery) {
              this.box(ax + c, y, tz, ax + c, yy - 1, tz, rafter);
              this.box(bx - c, y, tz, bx - c, yy - 1, tz, rafter);
            }
          }
        }
      }
      return y + courses - 1;
    },

    /** Hollow room shell: walls of m from y0..y1, floor at y0-1 left as is. */
    walls(x0, z0, x1, z1, y0, y1, m) {
      const ax = Math.min(x0, x1), bx = Math.max(x0, x1);
      const az = Math.min(z0, z1), bz = Math.max(z0, z1);
      this.box(ax, y0, az, bx, y1, az, m);
      this.box(ax, y0, bz, bx, y1, bz, m);
      this.box(ax, y0, az, ax, y1, bz, m);
      this.box(bx, y0, az, bx, y1, bz, m);
    },

    /** Record an authored feature for tests, shape passes, and metadata. */
    feature(kind, data) { const f = { kind, ...data }; features.push(f); return f; },

    /** Record a `LARGE_MAP_LIGHTS`-compatible lamp descriptor (with explicit terrain/deck `y`). */
    recordLight(light) {
      const entry = Object.freeze({ ...light, y: Number.isFinite(light.y) ? light.y : this.top(light.x, light.z) });
      lights.push(entry);
      return entry;
    },

    /** Record a `SIGNS`-compatible wall sign descriptor for reference/tooling. */
    recordSign(sign) { signs.push(sign); return sign; },

    /** Keep a rectangle free of set pieces; the generator reopens it last. */
    reserve(x0, z0, x1, z1, height = 4, label = 'reserved') {
      reserved.push({
        minX: Math.floor(Math.min(x0, x1)), maxX: Math.floor(Math.max(x0, x1)),
        minZ: Math.floor(Math.min(z0, z1)), maxZ: Math.floor(Math.max(z0, z1)),
        height, label,
      });
    },
  };
  return kit;
}

/** Point-mirrored view of a kit about the map centre (SX-1-x, SZ-1-z). */
export function mirroredKit(kit) {
  const mx = (x) => kit.SX - 1 - x;
  const mz = (z) => kit.SZ - 1 - z;
  const view = Object.create(kit);
  Object.assign(view, {
    mirrored: true,
    get(x, y, z) { return kit.get(mx(x), y, mz(z)); },
    solid(x, y, z) { return kit.solid(mx(x), y, mz(z)); },
    set(x, y, z, m) { kit.set(mx(x), y, mz(z), m); },
    box(x0, y0, z0, x1, y1, z1, m) { kit.box(mx(x1), y0, mz(z1), mx(x0), y1, mz(z0), m); },
    top(x, z) { return kit.top(kit.SX - x - 1e-9, kit.SZ - z - 1e-9); },
    bed(x, z) { return kit.bed(kit.SX - x - 1e-9, kit.SZ - z - 1e-9); },
    waterAt(x, z) { return kit.waterAt(kit.SX - x - 1e-9, kit.SZ - z - 1e-9); },
    isWater(x, z) { return kit.isWater(kit.SX - x - 1e-9, kit.SZ - z - 1e-9); },
    isRoad(x, z, margin = 0) { return kit.isRoad(kit.SX - x - 1e-9, kit.SZ - z - 1e-9, margin); },
    surface(x, z) { return kit.surface(mx(x), mz(z)); },
    feature(kind, data) { return kit.feature(kind, mirrorFeature(data, kit.SX, kit.SZ)); },
    reserve(x0, z0, x1, z1, height, label) { kit.reserve(mx(x1), mz(z1), mx(x0), mz(z0), height, label); },
  });
  return view;
}

function mirrorFeature(data, SX, SZ) {
  const out = { ...data };
  if (Number.isFinite(out.x)) out.x = SX - out.x;
  if (Number.isFinite(out.z)) out.z = SZ - out.z;
  for (const [a, b] of [['minX', 'maxX'], ['minZ', 'maxZ']]) {
    if (Number.isFinite(out[a]) && Number.isFinite(out[b])) {
      const size = a === 'minX' ? SX : SZ;
      [out[a], out[b]] = [size - 1 - out[b], size - 1 - out[a]];
    }
  }
  return out;
}

/** Deterministic PRNG (mulberry32) for authored scatter. */
export function seededRandom(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// --------------------------------------------------- architectural primitives

/**
 * Steep Nordic alpine gable roof over [x0..x1] x [z0..z1] starting at `eaveY`.
 * - `pitch: '1:1'` (default): 45° courses compatible with `roofPitch` + `roofSkins` (mesh-pieces R1).
 * - `pitch: 'steep'`: dramatic 2:1 alpine chalet/stave roof (2 voxels up per 1 step inward).
 * - `overhang`: eave/verge overhang in cells (default 1).
 * - `rafterEnds`: places exposed dark timber rafter tails under overhanging eaves every 2 m.
 * - `snow`: adds a snow-cap crust on top of steep/flat roofs (leave `false` on `1:1` roofs that
 *   will be processed by `roofPitch`/`roofSkins`, which require open sky over roofing blocks!).
 * Returns `{ ridgeY, overhangBox }`.
 */
export function steepGableRoof(kit, x0, z0, x1, z1, eaveY, {
  axis = 'x',
  roofMat = FJORD_PALETTE.slateRoof,
  gableMat = FJORD_PALETTE.plaster,
  rafterMat = FJORD_PALETTE.timber,
  ridgeMat = FJORD_PALETTE.sootBrick,
  pitch = '1:1',
  overhang = 1,
  rafterEnds = true,
  snow = false,
  snowMat = FJORD_PALETTE.snow,
  dormers = false,
  trussEvery = 6,
} = {}) {
  const ax = Math.min(x0, x1), bx = Math.max(x0, x1);
  const az = Math.min(z0, z1), bz = Math.max(z0, z1);
  const rx0 = ax - overhang, rx1 = bx + overhang;
  const rz0 = az - overhang, rz1 = bz + overhang;
  let ridgeY = eaveY;

  if (pitch === 'steep') {
    const span = axis === 'x' ? bz - az : bx - ax;
    const steps = Math.ceil((span + 1) / 2);
    for (let c = 0; c < steps; c++) {
      const yLo = eaveY + c * 2;
      const yHi = yLo + 1;
      if (axis === 'x') {
        const zA = az + c, zB = bz - c;
        if (zA > zB) break;
        // Overhang only on lowest course; step cleanly inward.
        const sx0 = c === 0 ? rx0 : ax - (overhang > 0 ? 1 : 0);
        const sx1 = c === 0 ? rx1 : bx + (overhang > 0 ? 1 : 0);
        kit.box(sx0, yLo, zA - (c === 0 ? overhang : 0), sx1, yHi, zA, roofMat);
        kit.box(sx0, yLo, zB, sx1, yHi, zB + (c === 0 ? overhang : 0), roofMat);
        if (gableMat && zA + 1 <= zB - 1) {
          kit.box(ax, yLo, zA + 1, ax, yHi, zB - 1, gableMat);
          kit.box(bx, yLo, zA + 1, bx, yHi, zB - 1, gableMat);
        }
        // Internal rafters keep steep gable spans grounded.
        for (let tx = ax + trussEvery; tx < bx; tx += trussEvery) {
          if (zA + 1 <= zB - 1) {
            kit.set(tx, yLo, zA + 1, rafterMat);
            kit.set(tx, yLo, zB - 1, rafterMat);
          }
        }
        if (snow && c >= 1) {
          kit.box(ax, yHi + 1, zA, bx, yHi + 1, zA, snowMat);
          kit.box(ax, yHi + 1, zB, bx, yHi + 1, zB, snowMat);
        }
      } else {
        const xA = ax + c, xB = bx - c;
        if (xA > xB) break;
        const sz0 = c === 0 ? rz0 : az - (overhang > 0 ? 1 : 0);
        const sz1 = c === 0 ? rz1 : bz + (overhang > 0 ? 1 : 0);
        kit.box(xA - (c === 0 ? overhang : 0), yLo, sz0, xA, yHi, sz1, roofMat);
        kit.box(xB, yLo, sz0, xB + (c === 0 ? overhang : 0), yHi, sz1, roofMat);
        if (gableMat && xA + 1 <= xB - 1) {
          kit.box(xA + 1, yLo, az, xB - 1, yHi, az, gableMat);
          kit.box(xA + 1, yLo, bz, xB - 1, yHi, bz, gableMat);
        }
        for (let tz = az + trussEvery; tz < bz; tz += trussEvery) {
          if (xA + 1 <= xB - 1) {
            kit.set(xA + 1, yLo, tz, rafterMat);
            kit.set(xB - 1, yLo, tz, rafterMat);
          }
        }
        if (snow && c >= 1) {
          kit.box(xA, yHi + 1, az, xA, yHi + 1, bz, snowMat);
          kit.box(xB, yHi + 1, az, xB, yHi + 1, bz, snowMat);
        }
      }
      ridgeY = yHi;
    }
    // Crown ridge beam
    if (axis === 'x') kit.box(rx0, ridgeY, (az + bz) >> 1, rx1, ridgeY, (az + bz + 1) >> 1, ridgeMat);
    else kit.box((ax + bx) >> 1, ridgeY, rz0, (ax + bx + 1) >> 1, ridgeY, rz1, ridgeMat);
  } else {
    // Standard 1:1 gable roof — directly compatible with `roofPitch` + `mesh-pieces/roofs.js`.
    // Full ceiling course along the perimeter eave keeps overhangs structurally tied.
    kit.walls(ax, az, bx, bz, eaveY, eaveY, roofMat);
    ridgeY = kit.gableRoof(rx0, rz0, rx1, rz1, eaveY, axis, roofMat, gableMat, { trussMat: rafterMat, trussEvery });
    if (dormers && (axis === 'x' ? bx - ax >= 10 : bz - az >= 10)) {
      const mid = axis === 'x' ? (ax + bx) >> 1 : (az + bz) >> 1;
      if (axis === 'x') {
        for (const [zSide, dz] of [[az + 1, -1], [bz - 1, 1]]) {
          kit.box(mid - 1, eaveY + 1, zSide, mid + 1, eaveY + 3, zSide + dz, gableMat);
          kit.set(mid, eaveY + 2, zSide + dz, GLASS);
          kit.box(mid - 1, eaveY + 4, zSide, mid + 1, eaveY + 4, zSide + dz, roofMat);
        }
      } else {
        for (const [xSide, dx] of [[ax + 1, -1], [bx - 1, 1]]) {
          kit.box(xSide, eaveY + 1, mid - 1, xSide + dx, eaveY + 3, mid + 1, gableMat);
          kit.set(xSide + dx, eaveY + 2, mid, GLASS);
          kit.box(xSide, eaveY + 4, mid - 1, xSide + dx, eaveY + 4, mid + 1, roofMat);
        }
      }
    }
  }

  // Exposed dark timber rafter tails under overhanging eaves (every 3 m)
  if (rafterEnds && overhang > 0) {
    if (axis === 'x') {
      for (let x = ax + 1; x <= bx - 1; x += 3) {
        kit.set(x, eaveY - 1, az - 1, rafterMat);
        kit.set(x, eaveY - 1, bz + 1, rafterMat);
      }
    } else {
      for (let z = az + 1; z <= bz - 1; z += 3) {
        kit.set(ax - 1, eaveY - 1, z, rafterMat);
        kit.set(bx + 1, eaveY - 1, z, rafterMat);
      }
    }
  }

  return {
    ridgeY,
    overhangBox: { x0: rx0, y0: eaveY, z0: rz0, x1: rx1, y1: ridgeY, z1: rz1 },
  };
}

/**
 * Multi-storey enterable Nordic Alpine or Industrial building with:
 * - Grounded stone plinth & foundation
 * - Solid >=1 m exterior walls for clean VoxelLightVolume occlusion
 * - Automatic interior structural columns wherever clear span exceeds material limits
 * - Walkable interior staircases with clean floor openings (recorded for `flight()` shaping!)
 * - Optional interior partition walls with 2x3 doorways
 * - Optional `ROOFLIGHT` skylight bays (with structural purlin ribs)
 * - Recessed `MC_GLOWSTONE` / `MOLTEN` ceiling lamps spaced <= 14 m (recorded for `cagedLamp()`)
 * - Optional exterior windward snowdrift banking
 *
 * Records a rich `kit.feature('building', ...)` object and returns it.
 */
export function nordicBuilding(kit, x0, z0, x1, z1, {
  id = null,
  floors = 2,
  storeyH = 4,
  axis = 'x',
  doors = ['s'],
  wall = FJORD_PALETTE.plaster,
  plinth = FJORD_PALETTE.cobble,
  quoin = FJORD_PALETTE.quoin,
  floorMat = FJORD_PALETTE.plank,
  roofMat = FJORD_PALETTE.slateRoof,
  gableMat = null,
  trimMat = FJORD_PALETTE.timber,
  roofStyle = 'gable', // 'gable' | 'steep' | 'flat' | 'monitor'
  pitchOverhang = 1,
  skylights = false,
  lights = true,
  lightMat = FJORD_PALETTE.lamp,
  partitions = true,
  stairs = true,
  stairCorner = 'nw',  // 'nw' | 'ne' | 'sw' | 'se'
  windows = true,
  windowH = 2,
  closed = false,
  hard = false,
  flag = null,
  floorY = null,
  snowDrifts = false,
  snowRoof = false,
  dormers = false,
  interior = 'empty',  // 'empty' | 'quarters' | 'workshop' | 'office' | 'hall'
} = {}) {
  const ax = Math.min(x0, x1), bx = Math.max(x0, x1);
  const az = Math.min(z0, z1), bz = Math.max(z0, z1);
  const w = bx - ax + 1, d = bz - az + 1;
  const y = floorY ?? kit.maxTop(ax, az, bx, bz);
  const eave = y + floors * storeyH;
  const gable = gableMat ?? wall;

  // 1. Solid grounded foundation & cleared interior envelope
  kit.foundation(ax, az, bx, bz, y, floorMat, plinth, floors * storeyH + 2);

  // 2. Solid exterior walls (>=1 m thick for clean light bake occlusion) + stone plinth + corner quoins
  kit.walls(ax, az, bx, bz, y + 1, eave, wall);
  kit.walls(ax, az, bx, bz, y + 1, Math.min(eave, y + 2), plinth);
  for (const [cx, cz] of [[ax, az], [bx, az], [ax, bz], [bx, bz]]) {
    kit.box(cx, y + 2, cz, cx, eave, cz, quoin);
  }
  // Belt trim course between storeys
  for (let f = 1; f < floors; f++) {
    const fy = y + f * storeyH;
    kit.walls(ax, az, bx, bz, fy, fy, trimMat);
  }

  // 3. Determine interior column grid so NO floor/roof ever exceeds safe structural span
  const innerW = w - 2, innerD = d - 2;
  const floorSpan = safeSpanOf(floorMat);
  const roofSpan = Math.min(safeSpanOf(roofMat), skylights ? safeSpanOf(ROOFLIGHT) : 10);
  const stepX = Math.max(4, Math.min(floorSpan * 2 - 1, roofSpan * 2 - 1, 8));
  const stepZ = stepX;
  const needColsX = innerW > floorSpan * 2 || (roofStyle !== 'gable' && innerW > roofSpan * 2);
  const needColsZ = innerD > floorSpan * 2 || (roofStyle !== 'gable' && innerD > roofSpan * 2);
  const colXs = [];
  const colZs = [];
  if (needColsX || needColsZ) {
    for (let cx = ax + stepX; cx <= bx - 3; cx += stepX) colXs.push(cx);
    for (let cz = az + stepZ; cz <= bz - 3; cz += stepZ) colZs.push(cz);
    if (!colXs.length && needColsX) colXs.push((ax + bx) >> 1);
    if (!colZs.length && needColsZ) colZs.push((az + bz) >> 1);
  }

  // 4. Upper floors, interior partitions & walkable staircases
  const stairRecords = [];
  const canStair = stairs && !closed && floors > 1 && innerW >= 5 && innerD >= 5;
  const stairRun = storeyH - 1; // 3 steps for storeyH=4, 4 steps for storeyH=5
  for (let f = 1; f < floors; f++) {
    const fy = y + f * storeyH;
    const base = fy - storeyH;
    kit.box(ax + 1, fy, az + 1, bx - 1, fy, bz - 1, floorMat);
    if (canStair) {
      const east = stairCorner.endsWith('e');
      const south = stairCorner.startsWith('s');
      const sz0 = south ? bz - 2 : az + 1;
      const sz1 = sz0 + 1;
      const sxStart = east ? bx - 1 - stairRun : ax + 1;
      const rise = east ? '-x' : '+x';
      // Clear headroom slot in upper floor (steps + landing entry)
      const openX0 = east ? sxStart - 1 : sxStart;
      const openX1 = east ? sxStart + stairRun : sxStart + stairRun + 1;
      kit.box(Math.max(ax + 1, openX0), fy, sz0, Math.min(bx - 1, openX1), fy, sz1, AIR);
      for (let s = 0; s < stairRun; s++) {
        const sx = east ? sxStart + stairRun - 1 - s : sxStart + s;
        kit.box(sx, base + 1, sz0, sx, base + 1 + s, sz1, floorMat);
      }
      stairRecords.push({
        x0: sxStart, y0: base + 1, z0: sz0,
        x1: sxStart + stairRun - 1, y1: base + stairRun, z1: sz1,
        rise, material: floorMat,
      });
    }
  }

  // Grounded structural columns from floorY+1 up to eave (avoiding stair slots)
  const inStair = (x, z) => stairRecords.some((s) => x >= s.x0 - 1 && x <= s.x1 + 1 && z >= s.z0 - 1 && z <= s.z1 + 1);
  const colMat = floorMat === CONCRETE || wall === CONCRETE ? CONCRETE : trimMat;
  for (const cx of colXs) {
    for (const cz of colZs) {
      if (inStair(cx, cz)) continue;
      kit.box(cx, y + 1, cz, cx, eave, cz, colMat);
    }
  }

  // Optional tactical interior partition on ground floor (for larger buildings >= 11m)
  if (partitions && !closed && innerW >= 9 && innerD >= 7 && interior !== 'hall') {
    const px = (ax + bx) >> 1;
    const pzDoor = (az + bz) >> 1;
    if (!inStair(px, az + 2) && !inStair(px, bz - 2)) {
      kit.box(px, y + 1, az + 1, px, y + storeyH - 1, bz - 1, wall);
      kit.box(px, y + 1, pzDoor - 1, px, y + 3, pzDoor, AIR); // 2x3 interior doorway
    }
  }

  // 5. Recessed window openings filled with GLASS (always sitting on a solid sill course >= y+2!)
  const windowRuns = [];
  if (windows) {
    const wh = Math.min(windowH, Math.max(1, storeyH - 2));
    for (let f = 0; f < floors; f++) {
      const wy0 = y + 2 + f * storeyH;
      const wy1 = wy0 + wh - 1;
      for (let x = ax + 2; x <= bx - 2; x += 3) {
        kit.box(x, wy0, az, x, wy1, az, GLASS);
        kit.box(x, wy0, bz, x, wy1, bz, GLASS);
        windowRuns.push({ face: '-z', line: az, u0: x, u1: x, y0: wy0, y1: wy1 });
        windowRuns.push({ face: '+z', line: bz, u0: x, u1: x, y0: wy0, y1: wy1 });
      }
      for (let z = az + 2; z <= bz - 2; z += 3) {
        kit.box(ax, wy0, z, ax, wy1, z, GLASS);
        kit.box(bx, wy0, z, bx, wy1, z, GLASS);
        windowRuns.push({ face: '-x', line: ax, u0: z, u1: z, y0: wy0, y1: wy1 });
        windowRuns.push({ face: '+x', line: bx, u0: z, u1: z, y0: wy0, y1: wy1 });
      }
    }
  }

  // 6. Ground-floor doorways (2 wide x 3 tall, or barred timber if closed)
  const mx = (ax + bx) >> 1, mz = (az + bz) >> 1;
  const doorFill = closed ? trimMat : AIR;
  const doorH = Math.min(3, storeyH - 1);
  const doorRecords = [];
  for (const dir of doors) {
    if (dir === 'n') {
      kit.box(mx - 1, y + 1, az, mx, y + doorH, az, doorFill);
      doorRecords.push({ face: '-z', line: az, u0: mx - 1, u1: mx, y0: y + 1, y1: y + doorH });
    } else if (dir === 's') {
      kit.box(mx - 1, y + 1, bz, mx, y + doorH, bz, doorFill);
      doorRecords.push({ face: '+z', line: bz, u0: mx - 1, u1: mx, y0: y + 1, y1: y + doorH });
    } else if (dir === 'w') {
      kit.box(ax, y + 1, mz - 1, ax, y + doorH, mz, doorFill);
      doorRecords.push({ face: '-x', line: ax, u0: mz - 1, u1: mz, y0: y + 1, y1: y + doorH });
    } else if (dir === 'e') {
      kit.box(bx, y + 1, mz - 1, bx, y + doorH, mz, doorFill);
      doorRecords.push({ face: '+x', line: bx, u0: mz - 1, u1: mz, y0: y + 1, y1: y + doorH });
    }
  }

  // 7. Roof construction + optional ROOFLIGHT skylight bays
  let ridge = eave + 1;
  if (roofStyle === 'flat') {
    kit.box(ax, eave + 1, az, bx, eave + 1, bz, roofMat);
    kit.walls(ax, az, bx, bz, eave + 2, eave + 2, plinth);
    if (skylights && innerW >= 5 && innerD >= 5) {
      for (let sx = ax + 2; sx <= bx - 2; sx++) {
        for (let sz = az + 2; sz <= bz - 2; sz++) {
          // Leave structural purlin ribs every 4 cells so ROOFLIGHT (span 6) is always solid.
          if ((sx - ax) % 4 === 0 || (sz - az) % 4 === 0) continue;
          kit.set(sx, eave + 1, sz, ROOFLIGHT);
        }
      }
    }
    if (snowRoof && !skylights) kit.box(ax + 1, eave + 2, az + 1, bx - 1, eave + 2, bz - 1, FJORD_PALETTE.snow);
    ridge = eave + 2;
  } else if (roofStyle === 'monitor') {
    // Industrial flat/pitched hall with a raised clerestory monitor skylight along the spine.
    kit.box(ax - pitchOverhang, eave + 1, az - pitchOverhang, bx + pitchOverhang, eave + 1, bz + pitchOverhang, roofMat);
    const monW = Math.max(2, Math.floor((axis === 'x' ? innerD : innerW) * 0.35));
    if (axis === 'x') {
      const mz0 = mz - Math.floor(monW / 2), mz1 = mz + Math.floor(monW / 2);
      kit.clear(ax + 2, eave + 1, mz0 + 1, bx - 2, eave + 1, mz1 - 1);
      kit.walls(ax + 1, mz0, bx - 1, mz1, eave + 2, eave + 3, roofMat);
      for (let x = ax + 2; x <= bx - 2; x++) {
        if ((x - ax) % 3 !== 0) { kit.set(x, eave + 2, mz0, GLASS); kit.set(x, eave + 2, mz1, GLASS); }
      }
      kit.box(ax + 1, eave + 4, mz0, bx - 1, eave + 4, mz1, roofMat);
      if (skylights) {
        for (let x = ax + 2; x <= bx - 2; x++) {
          if ((x - ax) % 4 === 0) continue;
          for (let z = mz0 + 1; z <= mz1 - 1; z++) kit.set(x, eave + 4, z, ROOFLIGHT);
        }
      }
      ridge = eave + 4;
    } else {
      const mx0 = mx - Math.floor(monW / 2), mx1 = mx + Math.floor(monW / 2);
      kit.clear(mx0 + 1, eave + 1, az + 2, mx1 - 1, eave + 1, bz - 2);
      kit.walls(mx0, az + 1, mx1, bz - 1, eave + 2, eave + 3, roofMat);
      for (let z = az + 2; z <= bz - 2; z++) {
        if ((z - az) % 3 !== 0) { kit.set(mx0, eave + 2, z, GLASS); kit.set(mx1, eave + 2, z, GLASS); }
      }
      kit.box(mx0, eave + 4, az + 1, mx1, eave + 4, bz - 1, roofMat);
      if (skylights) {
        for (let z = az + 2; z <= bz - 2; z++) {
          if ((z - az) % 4 === 0) continue;
          for (let x = mx0 + 1; x <= mx1 - 1; x++) kit.set(x, eave + 4, z, ROOFLIGHT);
        }
      }
      ridge = eave + 4;
    }
  } else {
    // Gable or steep alpine roof
    const ceilingMat = skylights ? ROOFLIGHT : floorMat;
    // Top ceiling slab (or open attic if roofStyle === 'steep' and interior === 'hall')
    if (interior !== 'hall') {
      kit.box(ax + 1, eave + 1, az + 1, bx - 1, eave + 1, bz - 1, floorMat);
      if (skylights) {
        for (let x = ax + 2; x <= bx - 2; x++) {
          for (let z = az + 2; z <= bz - 2; z++) {
            if ((x - ax) % 4 !== 0 && (z - az) % 4 !== 0) kit.set(x, eave + 1, z, ceilingMat);
          }
        }
      }
    }
    const built = steepGableRoof(kit, ax, az, bx, bz, eave + 1, {
      axis, roofMat, gableMat: gable, rafterMat: trimMat,
      pitch: roofStyle === 'steep' ? 'steep' : '1:1',
      overhang: pitchOverhang, snow: snowRoof && roofStyle === 'steep', dormers,
    });
    ridge = built.ridgeY;
  }

  // 8. Recessed interior voxel lights spaced <= 13 m for VoxelLightVolume (`cell = 2`)
  const lampRecords = [];
  if (lights && !closed) {
    const spacing = 12;
    for (let f = 0; f < floors; f++) {
      const ly = y + (f + 1) * storeyH; // ceiling level (or under-eave beam on top floor)
      const isTopFloor = f === floors - 1;
      const lampY = isTopFloor && roofStyle !== 'flat' && interior === 'hall' ? eave - 1 : ly;
      const xs = [];
      const zs = [];
      for (let lx = ax + Math.min(3, Math.floor(innerW / 2)); lx <= bx - 2; lx += spacing) xs.push(lx);
      for (let lz = az + Math.min(3, Math.floor(innerD / 2)); lz <= bz - 2; lz += spacing) zs.push(lz);
      if (!xs.length) xs.push(mx);
      if (!zs.length) zs.push(mz);
      for (const lx of xs) {
        for (const lz of zs) {
          if (inStair(lx, lz)) continue;
          // Recessed in ceiling or mounted on a grounded wall/beam — never floating unsupported
          if (kit.solid(lx, lampY, lz) || kit.solid(lx, lampY + 1, lz)) {
            kit.set(lx, lampY, lz, lightMat);
            lampRecords.push({ x: lx, y: lampY, z: lz, mount: 'ceiling', material: lightMat });
          }
        }
      }
    }
  }

  // 9. Simple interior furnishing presets (guaranteed clear of doorways & stairs)
  if (!closed && interior !== 'empty' && innerW >= 5 && innerD >= 5) {
    const clearOfDoors = (x, z) => !doorRecords.some((dr) => {
      const dx = dr.face[1] === 'z' ? Math.abs(x - (dr.u0 + dr.u1) / 2) : Math.abs(x - dr.line);
      const dz = dr.face[1] === 'z' ? Math.abs(z - dr.line) : Math.abs(z - (dr.u0 + dr.u1) / 2);
      return dx <= 2.5 && dz <= 2.5;
    });
    if (interior === 'quarters') {
      if (clearOfDoors(ax + 2, az + 2) && !inStair(ax + 2, az + 2)) {
        kit.box(ax + 1, y + 1, az + 1, ax + 3, y + 1, az + 2, PLANK);
      }
      if (clearOfDoors(bx - 2, bz - 2) && !inStair(bx - 2, bz - 2)) {
        kit.box(bx - 2, y + 1, bz - 2, bx - 1, y + 1, bz - 1, FJORD_PALETTE.crate);
      }
    } else if (interior === 'workshop') {
      if (clearOfDoors(bx - 2, az + 2) && !inStair(bx - 2, az + 2)) {
        kit.box(bx - 3, y + 1, az + 1, bx - 1, y + 1, az + 1, METAL);
        kit.set(bx - 2, y + 2, az + 1, RUST);
      }
    } else if (interior === 'office') {
      if (clearOfDoors(mx, mz) && !inStair(mx, mz)) {
        kit.box(mx - 1, y + 1, mz, mx + 1, y + 1, mz, PLANK);
      }
    }
  }

  // 10. Optional exterior windward snowdrifts along north/west walls (skipping doors/roads)
  if (snowDrifts) {
    if (!doors.includes('n')) snowDrift(kit, ax, az - 2, bx, az - 1, { height: 2, wallEdge: '+z' });
    if (!doors.includes('w')) snowDrift(kit, ax - 2, az, ax - 1, bz, { height: 2, wallEdge: '+x' });
  }

  const record = kit.feature('building', {
    ...(id ? { id } : {}),
    ...(flag ? { flag } : {}),
    minX: ax, minZ: az, maxX: bx, maxZ: bz,
    floorY: y, eave, ridge, floors, storeyH, axis,
    wall, roofMat, quoin, trimMat, roofStyle,
    enterable: !closed && doors.length > 0,
    closed,
    ...(hard ? { hard: true } : {}),
    doors: doorRecords,
    stairs: stairRecords,
    windows: windowRuns,
    lamps: lampRecords,
  });
  if (hard && id && flag) kit.feature('hard-building', { flag, id, minX: ax, minZ: az, maxX: bx, maxZ: bz });
  return record;
}

/**
 * Reinforced Nordic coastal/alpine concrete bunker & casemate.
 * Features thick grounded walls, segmented firing slits (for `embrasure`),
 * baffled rear blast-door entry, rooftop `BARRICADE` parapet, interior support
 * columns when wide, recessed `MC_GLOWSTONE` lamps, and optional snow/earth camo.
 */
export function concreteBunker(kit, x0, z0, x1, z1, {
  id = null,
  flag = null,
  slits = ['w'],          // faces with firing slits: 'n' | 's' | 'e' | 'w'
  door = 'e',             // rear entry face: 'n' | 's' | 'e' | 'w'
  height = 4,             // interior + roof height above floorY
  parapet = true,         // rooftop sandbag/concrete fighting rim
  snowCap = true,         // camouflage snow/earth layer on roof
  lights = true,
  floorY = null,
  hard = true,
} = {}) {
  const ax = Math.min(x0, x1), bx = Math.max(x0, x1);
  const az = Math.min(z0, z1), bz = Math.max(z0, z1);
  const y = floorY ?? kit.maxTop(ax, az, bx, bz);
  const roofY = y + height;

  // Grounded heavy concrete slab + overhang lip
  kit.foundation(ax - 1, az - 1, bx + 1, bz + 1, y, CONCRETE, CONCRETE, height + 3);
  kit.walls(ax, az, bx, bz, y + 1, roofY - 1, CONCRETE);
  kit.walls(ax, az, bx, bz, y + 1, y + 1, FJORD_PALETTE.granite);
  // Overhanging concrete brow slab
  kit.box(ax - 1, roofY, az - 1, bx + 1, roofY, bz + 1, CONCRETE);

  // Central concrete support pier for wide casemates (> 12 m interior)
  const mx = (ax + bx) >> 1, mz = (az + bz) >> 1;
  if (bx - ax >= 12 && bz - az >= 12) {
    kit.box(mx, y + 1, mz, mx, roofY - 1, mz, CONCRETE);
  }

  // Firing slits: segmented with concrete mullions every 4 m so brow span stays <= 2
  const slitRecords = [];
  const sy = y + 2;
  for (const side of slits) {
    if (side === 'w' || side === 'e') {
      const lx = side === 'w' ? ax : bx;
      const face = side === 'w' ? '-x' : '+x';
      for (let z = az + 2; z <= bz - 2; z += 4) {
        const zEnd = Math.min(bz - 2, z + 2);
        kit.box(lx, sy, z, lx, sy, zEnd, AIR);
        slitRecords.push({ face, x0: lx, y0: sy, z0: z, x1: lx, y1: sy, z1: zEnd, roof: roofY });
      }
    } else if (side === 'n' || side === 's') {
      const lz = side === 'n' ? az : bz;
      const face = side === 'n' ? '-z' : '+z';
      for (let x = ax + 2; x <= bx - 2; x += 4) {
        const xEnd = Math.min(bx - 2, x + 2);
        kit.box(x, sy, lz, xEnd, sy, lz, AIR);
        slitRecords.push({ face, x0: x, y0: sy, z0: lz, x1: xEnd, y1: sy, z1: lz, roof: roofY });
      }
    }
  }

  // Baffled rear blast-door entry (2 wide x 3 tall + protective blast wall 2 m outside)
  const doorH = Math.min(3, height - 1);
  if (door === 'e') {
    kit.box(bx, y + 1, mz - 1, bx, y + doorH, mz, AIR);
    kit.box(bx + 2, y + 1, mz - 2, bx + 2, y + doorH, mz + 1, CONCRETE);
    kit.box(bx + 1, roofY, mz - 2, bx + 2, roofY, mz + 1, CONCRETE);
  } else if (door === 'w') {
    kit.box(ax, y + 1, mz - 1, ax, y + doorH, mz, AIR);
    kit.box(ax - 2, y + 1, mz - 2, ax - 2, y + doorH, mz + 1, CONCRETE);
    kit.box(ax - 2, roofY, mz - 2, ax - 1, roofY, mz + 1, CONCRETE);
  } else if (door === 'n') {
    kit.box(mx - 1, y + 1, az, mx, y + doorH, az, AIR);
    kit.box(mx - 2, y + 1, az - 2, mx + 1, y + doorH, az - 2, CONCRETE);
    kit.box(mx - 2, roofY, az - 2, mx + 1, roofY, az - 1, CONCRETE);
  } else if (door === 's') {
    kit.box(mx - 1, y + 1, bz, mx, y + doorH, bz, AIR);
    kit.box(mx - 2, y + 1, bz + 2, mx + 1, y + doorH, bz + 2, CONCRETE);
    kit.box(mx - 2, roofY, bz + 1, mx + 1, roofY, bz + 2, CONCRETE);
  }

  // Rooftop sandbag parapet & camo snow cap
  if (parapet) {
    kit.walls(ax, az, bx, bz, roofY + 1, roofY + 1, BARRICADE);
    if (snowCap) kit.box(ax + 1, roofY + 1, az + 1, bx - 1, roofY + 1, bz - 1, FJORD_PALETTE.snow);
  } else if (snowCap) {
    kit.box(ax, roofY + 1, az, bx, roofY + 1, bz, FJORD_PALETTE.snow);
  }

  // Recessed interior overhead bunker lamps (every 10 m) & tactical interior props
  const lampRecords = [];
  if (lights) {
    for (let lx = ax + 2; lx <= bx - 2; lx += 10) {
      for (let lz = az + 2; lz <= bz - 2; lz += 10) {
        kit.set(lx, roofY, lz, FJORD_PALETTE.lamp);
        lampRecords.push({ x: lx, y: roofY, z: lz, mount: 'ceiling', material: FJORD_PALETTE.lamp });
      }
    }
    if (!lampRecords.length) {
      kit.set(mx, roofY, mz, FJORD_PALETTE.lamp);
      lampRecords.push({ x: mx, y: roofY, z: mz, mount: 'ceiling', material: FJORD_PALETTE.lamp });
    }
  }
  // Interior ammo bench & gun mount
  if (bx - ax >= 5 && bz - az >= 5) {
    kit.box(ax + 1, y + 1, az + 1, ax + 2, y + 1, az + 1, PLANK);
    kit.set(bx - 1, y + 1, bz - 1, METAL);
  }

  const record = kit.feature('building', {
    ...(id ? { id } : {}),
    ...(flag ? { flag } : {}),
    minX: ax, minZ: az, maxX: bx, maxZ: bz,
    floorY: y, eave: roofY, ridge: roofY + (parapet ? 1 : 0),
    enterable: true, hard, bunker: true,
    slits: slitRecords,
    lamps: lampRecords,
  });
  if (hard && id && flag) kit.feature('hard-building', { flag, id, minX: ax, minZ: az, maxX: bx, maxZ: bz });
  return record;
}

/**
 * Heavy Nordic harbor quay / seawall built solidly from fjord bed up to `deckY`.
 * Includes dark wet stone courses at water level, metal bumper fenders every
 * `fenderEvery` cells, pale coping strip along the water edge, and mooring bollards.
 */
export function quayWall(kit, x0, z0, x1, z1, deckY, {
  waterEdge = '+x', // '+x' | '-x' | '+z' | '-z'
  wallMat = CONCRETE,
  wetMat = FJORD_PALETTE.granite,
  copingMat = FJORD_PALETTE.concreteLight,
  deckMat = CONCRETE,
  fenderEvery = 5,
  bollardEvery = 10,
} = {}) {
  const ax = Math.min(x0, x1), bx = Math.max(x0, x1);
  const az = Math.min(z0, z1), bz = Math.max(z0, z1);
  const waterY = kit.waterSurface ?? 22;

  for (let z = az; z <= bz; z++) {
    for (let x = ax; x <= bx; x++) {
      const floor = Math.min(kit.bed(x, z), kit.top(x, z));
      const onEdge = (waterEdge === '+x' && x === bx) || (waterEdge === '-x' && x === ax)
        || (waterEdge === '+z' && z === bz) || (waterEdge === '-z' && z === az);
      for (let y = floor + 1; y <= deckY; y++) {
        let m = wallMat;
        if (y === deckY) m = onEdge ? copingMat : deckMat;
        else if (onEdge && y <= waterY + 1) m = wetMat;
        kit.set(x, y, z, m);
      }
      // Clear air above quay deck
      kit.box(x, deckY + 1, z, x, deckY + 6, z, AIR);
      // Vertical steel fender strips & mooring bollards along the water edge
      if (onEdge) {
        const along = waterEdge[1] === 'x' ? z - az : x - ax;
        if (fenderEvery > 0 && along % fenderEvery === 2) {
          kit.box(x, Math.max(floor + 1, waterY - 1), z, x, deckY - 1, z, METAL);
        }
        if (bollardEvery > 0 && along > 1 && along % bollardEvery === 4) {
          kit.set(x, deckY + 1, z, METAL);
        }
      }
    }
  }
  return kit.feature('quay', { minX: ax, minZ: az, maxX: bx, maxZ: bz, deckY, waterEdge });
}

/**
 * Timber or concrete fjord pier extending over open water.
 * Grounded pilings run cleanly to the fjord bed every `pileEvery` m (<= 4 m,
 * safe structural span) with steel stringers and decked walkways.
 */
export function pier(kit, x0, z0, x1, z1, deckY, {
  axis = 'x',
  deckMat = PLANK,
  pileMat = FJORD_PALETTE.timber,
  stringerMat = METAL,
  pileEvery = 4,
  bollards = true,
  railSides = [], // subset of ['n', 's', 'e', 'w']
} = {}) {
  const ax = Math.min(x0, x1), bx = Math.max(x0, x1);
  const az = Math.min(z0, z1), bz = Math.max(z0, z1);
  const w = bx - ax + 1, d = bz - az + 1;

  // Pilings grounded to fjord bed
  const xs = [];
  const zs = [];
  if (axis === 'x') {
    for (let x = ax; x <= bx; x += pileEvery) xs.push(x);
    if (xs.at(-1) !== bx) xs.push(bx);
    zs.push(az, bz);
    if (d > 8) zs.push((az + bz) >> 1);
  } else {
    for (let z = az; z <= bz; z += pileEvery) zs.push(z);
    if (zs.at(-1) !== bz) zs.push(bz);
    xs.push(ax, bx);
    if (w > 8) xs.push((ax + bx) >> 1);
  }
  for (const x of xs) {
    for (const z of zs) {
      const floor = Math.min(kit.bed(x, z), kit.top(x, z));
      kit.box(x, Math.max(1, floor), z, x, deckY - 1, z, pileMat);
      if (bollards && (x === ax || x === bx || z === az || z === bz)) {
        kit.set(x, deckY + 1, z, METAL);
      }
    }
  }

  // Steel edge stringers (heavy span 10) + deck surface
  kit.walls(ax, az, bx, bz, deckY - 1, deckY - 1, stringerMat);
  kit.box(ax, deckY, az, bx, deckY, bz, deckMat);
  kit.box(ax, deckY + 1, az, bx, deckY + 5, bz, AIR);

  // Restore bollards on pilings after clear
  if (bollards) {
    for (let i = 0; i < xs.length; i += 2) {
      for (const z of [az, bz]) kit.set(xs[i], deckY + 1, z, METAL);
    }
  }
  for (const side of railSides) {
    if (side === 'n') kit.box(ax, deckY + 1, az, bx, deckY + 1, az, RUST);
    if (side === 's') kit.box(ax, deckY + 1, bz, bx, deckY + 1, bz, RUST);
    if (side === 'w') kit.box(ax, deckY + 1, az, ax, deckY + 1, bz, RUST);
    if (side === 'e') kit.box(bx, deckY + 1, az, bx, deckY + 1, bz, RUST);
  }

  return kit.feature('pier', { minX: ax, minZ: az, maxX: bx, maxZ: bz, deckY, axis });
}

/**
 * Grounded industrial steel gantry / crane / bridge truss voxel skeleton.
 * Builds exact `METAL` chords/verticals and `RUST` Warren diagonals, grounded
 * to terrain/bed at all 4 legs, and returns a box + spec suitable for
 * `lattice-parts.js` (`trussSpanParts`) in the site's shape & mesh-piece modules.
 */
export function trussScaffold(kit, x0, z0, x1, z1, y0, y1, {
  axis = 'x',
  bayEvery = 4,
  chordMat = METAL,
  webMat = RUST,
  deckY = null,
  deckMat = METAL,
  legs = true,
} = {}) {
  const ax = Math.min(x0, x1), bx = Math.max(x0, x1);
  const az = Math.min(z0, z1), bz = Math.max(z0, z1);
  const ay = Math.min(y0, y1), by = Math.max(y0, y1);

  // Corner legs (plus intermediate piers on spans > 14 m so METAL span 10 is never exceeded)
  if (legs) {
    const spanLen = axis === 'x' ? bx - ax : bz - az;
    const legSteps = [0];
    if (spanLen > 14) {
      const nPiers = Math.ceil(spanLen / 14);
      for (let i = 1; i < nPiers; i++) legSteps.push(Math.round((spanLen * i) / nPiers));
    }
    legSteps.push(spanLen);
    for (const off of legSteps) {
      const pairs = axis === 'x' ? [[ax + off, az], [ax + off, bz]] : [[ax, az + off], [bx, az + off]];
      for (const [lx, lz] of pairs) {
        const floor = Math.min(kit.bed(lx, lz), kit.top(lx, lz));
        kit.box(lx, Math.max(1, floor), lz, lx, by, lz, chordMat);
      }
    }
  }

  // Top & bottom chords + verticals + alternating 6-connected Warren diagonals
  if (axis === 'x') {
    for (const z of [az, bz]) {
      kit.box(ax, ay, z, bx, ay, z, chordMat);
      kit.box(ax, by, z, bx, by, z, chordMat);
      let idx = 0;
      for (let x = ax; x <= bx; x += bayEvery, idx++) {
        kit.box(x, ay, z, x, by, z, chordMat);
        const nx = Math.min(bx, x + bayEvery);
        if (nx > x) {
          if (idx % 2 === 0) kit.orthoLine(x, ay, z, nx, by, z, webMat);
          else kit.orthoLine(x, by, z, nx, ay, z, webMat);
        }
      }
    }
    // Cross ties between the two truss planes
    for (let x = ax; x <= bx; x += bayEvery) {
      kit.box(x, by, az, x, by, bz, chordMat);
      kit.box(x, ay, az, x, ay, bz, chordMat);
    }
  } else {
    for (const x of [ax, bx]) {
      kit.box(x, ay, az, x, ay, bz, chordMat);
      kit.box(x, by, az, x, by, bz, chordMat);
      let idx = 0;
      for (let z = az; z <= bz; z += bayEvery, idx++) {
        kit.box(x, ay, z, x, by, z, chordMat);
        const nz = Math.min(bz, z + bayEvery);
        if (nz > z) {
          if (idx % 2 === 0) kit.orthoLine(x, ay, z, x, by, nz, webMat);
          else kit.orthoLine(x, by, z, x, ay, nz, webMat);
        }
      }
    }
    for (let z = az; z <= bz; z += bayEvery) {
      kit.box(ax, by, z, bx, by, z, chordMat);
      kit.box(ax, ay, z, bx, ay, z, chordMat);
    }
  }

  if (Number.isFinite(deckY)) kit.box(ax, deckY, az, bx, deckY, bz, deckMat);

  return kit.feature('truss', {
    minX: ax, minZ: az, maxX: bx, maxZ: bz, y0: ay, y1: by, axis, bayEvery,
  });
}

/**
 * Cylindrical industrial silo, fuel tank, water tower, radar base or stone keep.
 * Grounded to terrain on a stepped plinth, with steel hoop bands, conical or
 * domed cap, optional ground-floor entry door, and optional exterior ladder column.
 */
export function siloTower(kit, cx, cz, r, y0, height, {
  id = null,
  wallMat = CORRUGATED_STEEL,
  plinthMat = CONCRETE,
  bandMat = RUST,
  capMat = PALE,
  capStyle = 'cone', // 'cone' | 'dome' | 'flat'
  hollow = true,
  door = null,       // 'n' | 's' | 'e' | 'w' | null
  ladder = false,
  bandEvery = 6,
  beacon = false,
} = {}) {
  const baseY = Number.isFinite(y0) ? y0 : kit.top(cx, cz);
  const topY = baseY + height;
  const fx = Math.floor(cx), fz = Math.floor(cz);

  // Stepped concrete foundation plinth grounded to terrain under whole footprint
  const rPlinth = r + 0.6;
  for (let z = Math.floor(cz - rPlinth); z <= Math.ceil(cz + rPlinth); z++) {
    for (let x = Math.floor(cx - rPlinth); x <= Math.ceil(cx + rPlinth); x++) {
      if ((x + 0.5 - cx) ** 2 + (z + 0.5 - cz) ** 2 > rPlinth * rPlinth) continue;
      const g = Math.min(kit.bed(x, z), kit.top(x, z));
      kit.box(x, Math.max(1, g), z, x, baseY, z, plinthMat);
    }
  }

  // Main shaft & reinforcing hoop bands
  kit.cylinder(cx, cz, r, baseY + 1, topY, wallMat, hollow);
  if (bandEvery > 0) {
    for (let y = baseY + bandEvery; y < topY; y += bandEvery) {
      kit.cylinder(cx, cz, r + 0.35, y, y, bandMat, true);
    }
  }

  // Cap: conical roof, geodesic dome, or flat rimmed deck
  let crownY = topY;
  if (capStyle === 'cone') {
    const capLayers = Math.max(2, Math.ceil(r));
    for (let k = 1; k <= capLayers; k++) {
      const cr = Math.max(0.6, r * (1 - k / (capLayers + 0.5)));
      kit.cylinder(cx, cz, cr, topY + k, topY + k, capMat, false);
    }
    crownY = topY + capLayers;
  } else if (capStyle === 'dome') {
    // Solid stepped dome deck at topY ties dome rings cleanly with zero diagonal pins
    kit.cylinder(cx, cz, r, topY, topY, capMat, false);
    const domeH = Math.max(3, Math.round(r));
    for (let k = 1; k <= domeH; k++) {
      const frac = k / domeH;
      const cr = Math.max(0.6, r * Math.sqrt(Math.max(0, 1 - frac * frac)));
      kit.cylinder(cx, cz, cr, topY + k, topY + k, capMat, false);
    }
    crownY = topY + domeH;
  } else {
    kit.cylinder(cx, cz, r, topY, topY, capMat, false);
    kit.cylinder(cx, cz, r, topY + 1, topY + 1, bandMat, true);
    crownY = topY + 1;
  }

  // Optional aircraft warning beacon / finial
  if (beacon) {
    kit.box(fx, crownY + 1, fz, fx, crownY + 3, fz, METAL);
    kit.set(fx, crownY + 4, fz, TRUCK_RED);
    crownY += 4;
  }

  // Optional entry doorway
  if (door) {
    const rad = Math.round(r);
    if (door === 's') kit.box(fx - 1, baseY + 1, fz + rad - 1, fx, baseY + 3, fz + rad + 1, AIR);
    if (door === 'n') kit.box(fx - 1, baseY + 1, fz - rad - 1, fx, baseY + 3, fz - rad + 1, AIR);
    if (door === 'e') kit.box(fx + rad - 1, baseY + 1, fz - 1, fx + rad + 1, baseY + 3, fz, AIR);
    if (door === 'w') kit.box(fx - rad - 1, baseY + 1, fz - 1, fx - rad + 1, baseY + 3, fz, AIR);
  }

  // Optional exterior ladder column
  if (ladder) {
    const lx = Math.floor(cx + r) + 1;
    kit.box(lx, baseY + 1, fz, lx, topY, fz, METAL);
    kit.feature('ladder', {
      minX: lx + 1, maxX: lx + 2, minY: baseY + 1, maxY: topY + 1.2, minZ: fz, maxZ: fz + 1,
      face: 'x-', support: { x: lx, z: fz, y0: baseY + 1, y1: topY },
    });
  }

  return kit.feature('silo', {
    ...(id ? { id } : {}),
    x: cx, z: cz, r, baseY, topY, crownY, wallMat, capStyle,
  });
}

/**
 * Natural wind-sculpted snowdrift banking along windward wall bases.
 * Uses `fillStrictAir` so it never overwrites walls, water, or doors, and skips road cells.
 */
export function snowDrift(kit, x0, z0, x1, z1, {
  height = 2,
  wallEdge = '+z', // which edge of the box touches the wall: '+z' | '-z' | '+x' | '-x'
  material = FJORD_PALETTE.snow,
} = {}) {
  const ax = Math.min(x0, x1), bx = Math.max(x0, x1);
  const az = Math.min(z0, z1), bz = Math.max(z0, z1);
  const span = Math.max(1, wallEdge[1] === 'z' ? bz - az : bx - ax);
  for (let z = az; z <= bz; z++) {
    for (let x = ax; x <= bx; x++) {
      if (kit.isRoad(x, z, 1) || kit.isWater(x, z)) continue;
      const dist = wallEdge === '+z' ? bz - z
        : wallEdge === '-z' ? z - az
        : wallEdge === '+x' ? bx - x
        : x - ax;
      const t = 1 - dist / (span + 0.5);
      // Slight deterministic wave along drift crest
      const wave = ((Math.imul(x, 37) ^ Math.imul(z, 91)) & 3) === 0 ? 1 : 0;
      const h = Math.max(0, Math.round(t * height) - (dist > 0 ? wave : 0));
      if (h <= 0) continue;
      const g = kit.top(x, z);
      kit.fillStrictAir(x, g + 1, z, x, g + h, z, material);
    }
  }
}

// ------------------------------------------------------------ map post-passes

const GROUND_TOPS = new Set([
  DIRT, STONE, DUST_ROCK, GRAVEL, MUD, MC_CLAY, MC_GRAVEL, MEADOW, DRY_GRASS,
  FIELD_WHEAT, SCORCHED_EARTH, PINE_NEEDLES, SAND,
]);

/**
 * Auto-build grounded entrance steps outside every elevated doorway of every
 * enterable building, recording `'entrance'` features for `flight()` shaping.
 */
export function buildEntrances(kit, maxRun = 10) {
  const { roadIndex, kind } = kit.terrain;
  const cell = (x, z) => z * kit.SX + x;
  const groundBelow = (x, z, limit) => {
    for (let y = limit; y > 0; y--) if (kit.solid(x, y, z)) return y;
    return 0;
  };
  for (const b of kit.features.filter((f) => f.kind === 'building' && f.enterable && !f.open)) {
    const f = b.floorY;
    const ring = [];
    for (let x = b.minX; x <= b.maxX; x++) { ring.push([x, b.minZ, 0, -1]); ring.push([x, b.maxZ, 0, 1]); }
    for (let z = b.minZ + 1; z < b.maxZ; z++) { ring.push([b.minX, z, -1, 0]); ring.push([b.maxX, z, 1, 0]); }
    for (const [x, z, nx, nz] of ring) {
      if (kit.solid(x, f + 1, z) || kit.solid(x, f + 2, z) || !kit.solid(x, f, z)) continue;
      const under = kit.get(x, f - 1, z);
      const material = kit.solid(x, f - 1, z) && !GROUND_TOPS.has(under) ? under : FJORD_PALETTE.cobble;
      let steps = 0;
      for (let k = 1; k <= maxRun; k++) {
        const cx = x + nx * k, cz = z + nz * k;
        if (cx < 0 || cz < 0 || cx >= kit.SX || cz >= kit.SZ) break;
        const top = f - (k - 1);
        const g = groundBelow(cx, cz, top + 1);
        if (g >= top) break;
        const ci = cell(cx, cz);
        if (roadIndex?.[ci] || kind?.[ci] === FJORD_CELL_KIND.RIVER || kind?.[ci] === FJORD_CELL_KIND.FORD) break;
        let blocked = false;
        for (let y = g + 1; y <= top + 2 && !blocked; y++) {
          const v = kit.get(cx, y, cz);
          if (v !== AIR && v !== MC_WATER) blocked = true;
        }
        if (blocked) break;
        kit.box(cx, g + 1, cz, cx, top, cz, material);
        steps++;
      }
      if (steps) {
        kit.feature('entrance', {
          building: b.id ?? `${b.minX},${b.minZ}`, x, z, nx, nz, floorY: f, steps,
        });
      }
    }
  }
}

/** Keep `headroom` voxels of open air over every road and ford column. */
export function reopenRoads(kit, headroom = 5) {
  const { roadIndex, heights, kind } = kit.terrain;
  if (!roadIndex) return;
  for (let z = 0; z < kit.SZ; z++) {
    for (let x = 0; x < kit.SX; x++) {
      const i = z * kit.SX + x;
      if (!roadIndex[i] && kind?.[i] !== FJORD_CELL_KIND.FORD) continue;
      const top = heights[i];
      for (let y = top + 1; y <= top + headroom; y++) {
        const b = kit.get(x, y, z);
        if (b !== AIR && b !== MC_WATER) kit.set(x, y, z, AIR);
      }
    }
  }
}

/** Air above every reserved footprint (spawns, pads, flags) and a solid dry floor under it. */
export function reopenReserved(kit, reserved) {
  for (const r of reserved) {
    for (let z = r.minZ; z <= r.maxZ; z++) {
      for (let x = r.minX; x <= r.maxX; x++) {
        const floor = r.floorY ?? kit.top(x, z);
        if (!kit.solid(x, floor, z)) kit.set(x, floor, z, r.floor ?? GRAVEL);
        kit.box(x, floor + 1, z, x, floor + r.height, z, AIR);
      }
    }
  }
}
