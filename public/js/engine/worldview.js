import { TttSupplyView } from './ttt-supplies.js';
import { TttCorpseView } from './ttt-corpses.js';
import { TttWeaponView } from './ttt-weapons.js';
import { TttTrapView } from './ttt-traps.js';
import { getMapDimensions } from '../../../shared/world/dimensions.js';
import { BastionWorld } from './bastion-world.js';
import { ConquestWorld } from './conquest-world.js';
// WorldView: composition root for the client's visual world. Owns the THREE.Scene,
// lighting rig, texture atlas, chunk mesher, sky and voxel picking. Fed a live
// store reference ({ getBlock }) whose closure always reflects the latest netcode
// state, so every mesh rebuild and raycast reads current blocks.

import * as THREE from '../vendor/three.module.js';
import { buildAtlas, mapSurface } from './atlas.js';
import { ChunkStore } from './chunks.js';
import { FarTerrain } from './far-terrain.js';
import { GrassTufts } from './grass-tufts.js';
import { FoliageTufts } from './foliage.js';
import { buildInitialMesh } from './initial-mesh.js';
import { installSky } from './sky.js';
import { buildNuketownDetails } from './nuketown-details.js';
import { buildMinecraftB5Details } from './minecraft-b5-details.js';
import { buildWaterworldDetails } from './waterworld-details.js';
import { buildBikiniBottomDetails } from './bikini-bottom-details.js';
import { buildDepotDetails } from './depot-details.js';
import { tickFluidMaterials, applyWaterPalette, configureFluidQuality } from './fluid-material.js';
import { mapAtmosphere, resolveWeather } from './map-atmosphere.js';
import { buildMapBackdrop } from './map-backdrop.js';
import { buildAirspaceApron } from './airspace-apron.js';
import { mapApron } from '../../../shared/world/state.js';
import { isBattlefieldMap } from '../../../shared/world/battlefields.js';
import { boundaryRim } from '../../../shared/world/boundary-rim.js';
import { BoundaryDressing } from './boundary-dressing.js';
import { buildMapAmbience } from './map-ambience.js';
import { buildMapSigns } from './map-signs.js';
import { buildMapLights } from './map-lights.js';
import { SiteMarkers } from './site-markers.js';
import { PowerupView } from './powerup-view.js';
import { raycastVoxels } from '../../../shared/raycast.js';
import { AIR, BEDROCK, METAL, isSolidBlock } from '../../../shared/world/blocks.js';
import { deserializeBlocks, isMapFrame, parseMapFrame } from '../../../shared/world/serialize.js';
import { groundViewAccessor } from '../../../shared/world/ground-field.js';
import { createShapeColumns, solidFrom } from '../../../shared/world/voxel-shapes.js';
import { GRAPHICS_PROFILES } from './graphics-quality.js';
import { buildMeshPiecesAsync } from './mesh-pieces/index.js';
import {
  OutdoorLightVolume, VoxelLightVolume, createVoxelLightUniforms, bindVoxelLightVolume, updateViewExposure, largeWorldLightCell, prewarmLightWorker,
} from './voxel-light.js';
import { configureScorchPool } from '../weapons/scorch-decals.js';
import { bakeEnvironment } from './environment-map.js';
import { installFarFog, configureSceneFarFog } from './fog-chunk.js';
import { installLightLoop } from './light-loop.js';
import { installSceneWalk } from './scene-walk.js';
import { renderDistanceProfile } from './render-distance.js';
import { DynamicShadows, configureShadowRenderer } from './dynamic-shadows.js';
import { ContactShadows, presentCharacterFrame } from './contact-shadows.js';
import { bindCharacterLight, releaseCharacterLight } from './character-light.js';

installFarFog();
installLightLoop();

/** Distance of the directional sun from the map centre along its palette direction. */
const SUN_DISTANCE = 110;
/** Large worlds stream grass tufts per detail chunk at this share of the tier density. */
export const LARGE_WORLD_TUFT_DENSITY = 0.6;
/**
 * Streaming worlds (Frontier) mesh this square ring of 16m chunks around the
 * spawn before play starts (9 x 9 chunks, 64m each way); the far terrain keeps
 * a coarse surface under every chunk still queued.
 */
export const SPAWN_MESH_RADIUS = 4;

const PIECE_KEYWORDS = Object.freeze(['0', 'off', '1', 'planes', 'full']);

/**
 * Detail of the mesh pieces (engine/mesh-pieces) this map and tier draw: 'full' (tile courses, hero
 * pieces), 'planes' (smooth planes without courses) or false. Only the two Conquest battlefields
 * have piece sites; every other map keeps today's mesh vertex for vertex. `param` is a capture's or a
 * debug join's `?pieces=`: 0 | off (none), planes, full, 1 (the tier's knob, else full), or a list of
 * piece keys (roof,arch,...: only those, at the tier's detail); absent follows the tier's `meshPieces`
 * knob (graphics-quality.js).
 */
export function meshPieceTier(graphics, mapId, param = null) {
  const own = graphics?.meshPieces === 'full' || graphics?.meshPieces === 'planes' ? graphics.meshPieces : false;
  const tier = param === 'planes' || param === 'full' ? param
    : param === '0' || param === 'off' ? false
      : param ? own || 'full' : own;
  return isBattlefieldMap(mapId) ? tier : false;
}

/**
 * A read-only world (getBlock, shapeAt, shapesIn, dimensions) over a decoded map template
 * (`deserializeBlocks`): what the mesh pieces are built from, so a client builds the same pieces
 * whatever damage it joined into and a restored cell finds its piece again.
 */
export function templateWorld({ blocks, shapes, dimensions }) {
  const { sx, sy, sz } = dimensions;
  let columns = null;
  const getBlock = (x, y, z) => {
    x |= 0; y |= 0; z |= 0;
    if (y < 0) return BEDROCK;
    if (y >= sy) return AIR;
    if (x < 0 || x >= sx || z < 0 || z >= sz) return METAL;
    return blocks[(y * sz + z) * sx + x];
  };
  const inMap = (x, y, z) => x >= 0 && x < sx && y >= 0 && y < sy && z >= 0 && z < sz;
  const shapeAt = (x, y, z) => (shapes.size && inMap(x |= 0, y |= 0, z |= 0) ? shapes.get((y * sz + z) * sx + x) ?? null : null);
  const shapesIn = (cx, cz, visit) => {
    if (!shapes.size) return;
    if (!columns) {
      columns = createShapeColumns(dimensions);
      for (const [index, shape] of shapes) columns.set(index, shape);
    }
    columns.visit(cx, cz, visit);
  };
  getBlock.shapeAt = shapeAt;
  getBlock.shapesIn = shapesIn;
  getBlock.hasShapes = () => shapes.size > 0;
  return { getBlock, shapeAt, shapesIn, dimensions, hasShapes: shapes.size > 0 };
}

/** The piece keys a `?pieces=` list names (null: all of them). */
export function meshPieceKeys(param) {
  if (typeof param !== 'string' || !param || PIECE_KEYWORDS.includes(param)) return null;
  const keys = param.split(',').map(key => key.trim()).filter(Boolean);
  return keys.length ? keys : null;
}

/** Large worlds bake light in a worker: start it before the map is decoded. */
export function prewarmWorldView(mapMeta) {
  const { sx, sz } = getMapDimensions(mapMeta?.id);
  return sx * sz > 131072 ? prewarmLightWorker() : false;
}
const MAX_3D_TEXTURE_SIZE = 0x8073;

/** The GPU's 3D texture edge limit (WebGL2 guarantees 256), 2048 without a context. */
function max3DTextureSize(renderer) {
  try {
    const gl = renderer?.getContext?.();
    const size = gl?.getParameter?.(MAX_3D_TEXTURE_SIZE);
    return Number.isFinite(size) && size > 0 ? size : 2048;
  } catch {
    return 2048;
  }
}

const LADDER_RUNG_SPACING = 0.62;
const LADDER_RUNG_BOTTOM_INSET = 0.3;
const LADDER_RUNG_TOP_INSET = 0.1;

function ladderRungCount(ladder) {
  const usable = ladder.maxY - ladder.minY
    - LADDER_RUNG_BOTTOM_INSET - LADDER_RUNG_TOP_INSET;
  return usable < 0 ? 0 : Math.floor(usable / LADDER_RUNG_SPACING) + 1;
}

function buildLadderVisuals(mapMeta) {
  const ladders = Array.isArray(mapMeta?.ladders) ? mapMeta.ladders : [];
  if (ladders.length === 0) return null;

  let instanceCount = ladders.length * 2;
  for (const ladder of ladders) instanceCount += ladderRungCount(ladder);

  const geometry = new THREE.BoxGeometry(1, 1, 1);
  // Authored wall faces mark wooden block ladders; the foundry towers keep their steel.
  const wooden = ladders.some((ladder) => typeof ladder.face === 'string');
  const material = wooden
    ? new THREE.MeshStandardMaterial({ color: 0x8a6438, metalness: 0, roughness: 0.85 })
    : new THREE.MeshStandardMaterial({
      color: 0xffd21f,
      emissive: 0x6b2d00,
      emissiveIntensity: 0.9,
      metalness: 0.35,
      roughness: 0.42,
    });
  const mesh = new THREE.InstancedMesh(geometry, material, instanceCount);
  mesh.name = wooden ? 'block-ladders' : 'foundry-ladders';
  const matrix = new THREE.Matrix4();
  let instance = 0;

  const setBox = (x, y, z, sx, sy, sz) => {
    matrix.makeScale(sx, sy, sz);
    matrix.setPosition(x, y, z);
    mesh.setMatrixAt(instance++, matrix);
  };

  // Per ladder: its instance range and matrices, so a ladder whose `support`
  // column is gone can be hidden (refreshLadderSupport).
  const spans = [];
  for (const ladder of ladders) {
    const first = instance;
    // Rails run along the wall the ladder hangs on: -Z by default (foundry).
    const face = ladder.face || 'z-';
    const alongX = face === 'z-' || face === 'z+';
    const wall = face === 'z-' ? ladder.minZ + 0.055 : face === 'z+' ? ladder.maxZ - 0.055
      : face === 'x-' ? ladder.minX + 0.055 : ladder.maxX - 0.055;
    const inward = face === 'z-' || face === 'x-' ? 1 : -1;
    const low = (alongX ? ladder.minX : ladder.minZ) + 0.15;
    const high = (alongX ? ladder.maxX : ladder.maxZ) - 0.15;
    const railHeight = ladder.maxY - ladder.minY;
    const railY = ladder.minY + railHeight * 0.5;
    const place = (along, y, out, sizeAlong, sizeY, sizeOut) => (alongX
      ? setBox(along, y, out, sizeAlong, sizeY, sizeOut)
      : setBox(out, y, along, sizeOut, sizeY, sizeAlong));
    place(low, railY, wall, 0.075, railHeight, 0.075);
    place(high, railY, wall, 0.075, railHeight, 0.075);

    const rungCount = ladderRungCount(ladder);
    const rungWidth = high - low + 0.075;
    for (let i = 0; i < rungCount; i++) {
      const y = ladder.minY + LADDER_RUNG_BOTTOM_INSET + i * LADDER_RUNG_SPACING;
      place((low + high) * 0.5, y, wall + inward * 0.008, rungWidth, 0.065, 0.085);
    }
    if (ladder.support) {
      const matrices = [];
      for (let i = first; i < instance; i++) { const m = new THREE.Matrix4(); mesh.getMatrixAt(i, m); matrices.push(m); }
      spans.push({ ladder, first, matrices, shown: true });
    }
  }

  mesh.instanceMatrix.needsUpdate = true;
  if (typeof mesh.computeBoundingSphere === 'function') mesh.computeBoundingSphere();
  const group = new THREE.Group();
  group.name = 'ladder-group';
  group.add(mesh);
  return { group, mesh, geometry, material, spans };
}

/**
 * Hide the rails and rungs of every ladder whose `support` column
 * (mapMeta.ladders[].support {x, z, y0, y1}: the rungs or the post it hangs
 * on, ladderContact's climb rule) is less than a third standing, and show
 * them again once it is back (a rematch). `cells` (block deltas) limits the
 * check to the ladders whose column they touch; null checks every one.
 */
function refreshLadderSupport(visuals, solidAt, cells = null) {
  if (!visuals?.spans?.length) return false;
  let changed = false;
  const zero = new THREE.Matrix4().makeScale(0, 0, 0);
  for (const span of visuals.spans) {
    const s = span.ladder.support;
    if (cells && !cells.some(d => d.x === s.x && d.z === s.z && d.y >= s.y0 && d.y <= s.y1)) continue;
    let solid = 0;
    for (let y = s.y0; y <= s.y1; y++) if (solidAt(s.x, y, s.z)) solid++;
    const shown = solid * 3 >= s.y1 - s.y0 + 1;
    if (shown === span.shown) continue;
    span.shown = shown;
    span.matrices.forEach((m, i) => visuals.mesh.setMatrixAt(span.first + i, shown ? m : zero));
    changed = true;
  }
  if (changed) visuals.mesh.instanceMatrix.needsUpdate = true;
  return changed;
}

export class WorldView {
  /**
   * @param {{getBlock:Function,getBlockDamage?:Function,meta?:object}} storeRef
   * @param {object|null} mapMeta
   * @param {{graphics?:object,renderer?:object,weather?:string|null,meshPieces?:object|null}} options graphics
   *   tier knobs (graphics-quality.js), the WebGLRenderer used for one-off bakes and texture patches, an
   *   optional weather override (captures' ?weather=; else mapMeta.conquest.weather decides) and the
   *   map's mesh pieces (WorldView.buildMeshPieces, built before the first chunk meshes; null = none).
   */
  constructor(storeRef, mapMeta = null, {
    graphics = GRAPHICS_PROFILES.medium, renderer = null, captureTerrainStep = null, weather = null,
    meshPieces = null,
  } = {}) {
    if (!storeRef || typeof storeRef.getBlock !== 'function') {
      throw new TypeError('WorldView requires { getBlock }');
    }
    this.store = storeRef;
    // Render-only: a piece draws while the cells under it are as generated (chunks.js), so the
    // store survives rematch, restore and the killcam copy as is and is only dropped on dispose.
    this.meshPieces = meshPieces;
    this.replayTerrain = null;
    this.replayTouched = new Map();
    const visualBlock = (x, y, z) => (this.replayTerrain || this.store).getBlock(x, y, z);
    const visualDamage = (x, y, z) => (this.replayTerrain || this.store).getBlockDamage?.(x, y, z) || 0;
    // Shaped cells travel with the getter (docs/voxel-shapes.md); a store may
    // also offer the lookup itself.
    const visualShape = (x, y, z) => {
      const source = this.replayTerrain || this.store;
      return source.shapeAt ? source.shapeAt(x, y, z) : source.getBlock.shapeAt?.(x, y, z) ?? null;
    };
    visualShape.hasShapes = () => {
      const source = this.replayTerrain || this.store;
      return source.getBlock.hasShapes?.() ?? (typeof source.shapeAt === 'function' && source.hasShapes !== false);
    };
    visualBlock.shapeAt = visualShape;
    visualBlock.hasShapes = visualShape.hasShapes;
    // The smooth ground (shared/world/ground-field.js) as the drawn voxels have it, replay terrain included.
    visualBlock.groundField = groundViewAccessor(() => this.store.getBlock.groundField?.() ?? null, visualBlock);
    // And per 16 x 16 chunk column for the mesher, which cannot see the store's
    // index behind these closures and would scan every chunk of a shaped map.
    // A store without an index leaves the mesher to that scan.
    const visualShapesIn = typeof (storeRef.shapesIn ?? storeRef.getBlock.shapesIn) === 'function' ? (cx, cz, visit) => {
      const source = this.replayTerrain || this.store;
      if (source.shapesIn) source.shapesIn(cx, cz, visit);
      else source.getBlock.shapesIn(cx, cz, visit);
    } : null;
    if (visualShapesIn) visualBlock.shapesIn = visualShapesIn;
    const meta = mapMeta || storeRef.meta;
    this.weather = isBattlefieldMap(meta?.id) ? resolveWeather(meta, weather) : null;
    const palette = mapAtmosphere(meta?.id, { weather: this.weather });
    this.palette = palette;
    this.graphics = graphics;
    this.renderer = renderer;
    // Weather moods scale the large-world fog; main.js reads both densities from here.
    const distance = renderDistanceProfile(meta?.id, graphics.tier);
    // fogScale scales the ground haze, airFogScale (default: fogScale) the airborne one.
    const fogScale = Number.isFinite(palette.fogScale) ? palette.fogScale : 1;
    const airFogScale = Number.isFinite(palette.airFogScale) ? palette.airFogScale : fogScale;
    this.renderDistanceProfile = (fogScale !== 1 || airFogScale !== 1) && distance.fogGroundDensity != null ? Object.freeze({
      ...distance, fogGroundDensity: distance.fogGroundDensity * fogScale, fogAirDensity: distance.fogAirDensity * airFogScale,
    }) : distance;
    this.scorchCapacity = configureScorchPool(meta?.id);

    this.scene = new THREE.Scene();
    this.bastion = meta?.bastion ? new BastionWorld(this.scene, meta.bastion) : null;
    this.scene.fog = new THREE.FogExp2(palette.fog, palette.density);
    const dimensions = getMapDimensions(meta?.id);
    this.dimensions = dimensions;
    this.largeWorld = dimensions.sx * dimensions.sz > 131072;
    if (this.renderDistanceProfile.fogGroundDensity != null) this.scene.fog.density = this.renderDistanceProfile.fogGroundDensity;
    const center = new THREE.Vector3(dimensions.sx / 2, 0, dimensions.sz / 2);
    this.sunDir = new THREE.Vector3(...palette.sunDir).normalize();

    const hemi = new THREE.HemisphereLight(palette.skyLight, palette.groundLight, palette.ambient);
    hemi.name = 'hemi';
    this.scene.add(hemi);

    // The sun aims at the map centre; its target must live in the scene graph
    // or the light keeps pointing at the world origin.
    const sun = new THREE.DirectionalLight(palette.sun, palette.sunlight);
    sun.name = 'sun';
    sun.position.copy(center).addScaledVector(this.sunDir, SUN_DISTANCE);
    sun.target.position.copy(center);
    sun.castShadow = false;              // the voxel light volume bakes sun visibility
    this.scene.add(sun, sun.target);
    this.sun = sun;
    // High/Ultra add a sun shadow map (terrain, scenery and bodies); decided here, before
    // any world program compiles, and never toggled for the life of this map.
    configureFluidQuality(graphics);     // water shader detail, before any water material exists
    this.dynamicShadows = configureShadowRenderer(renderer, graphics)
      ? new DynamicShadows(this.scene, sun, {
        size: graphics.shadowMapSize, sunDir: this.sunDir, intensity: palette.light?.shadow ?? 0.75,
      })
      : null;

    // Prefiltered sky light for PBR surfaces, baked before any program compiles.
    this.environment = graphics.ibl ? bakeEnvironment(renderer, palette, this.sunDir) : null;
    if (this.environment) {
      this.scene.environment = this.environment.texture;
      this.scene.environmentIntensity = palette.envIntensity;
    }

    this.atlas = buildAtlas({
      anisotropy: graphics.anisotropy, normals: graphics.normalMaps, detail: graphics.terrainDetail,
    });
    this.lightUniforms = createVoxelLightUniforms();
    // Arena shells are drawn only up to their rim; the hidden courses above cast
    // no baked shade either (they stay solid for movement and projectiles).
    this.rim = boundaryRim(meta?.id);
    const litBlock = this.rim ? this.rim.wrap(visualBlock) : visualBlock;
    // Large worlds bake a coarse volume (2-voxel cells, 4 on Low) in a worker;
    // arena maps keep one cell per voxel. Same shaders, same program keys.
    const lightOptions = {
      sunDir: this.sunDir, emitters: () => this.mapLights?.emitters?.() || [], renderer, shapeAt: visualShape,
    };
    try {
      this.lightVolume = new VoxelLightVolume(litBlock, dimensions, this.largeWorld ? {
        ...lightOptions,
        // The raw voxels behind visualBlock (none while a replay shows other terrain).
        voxels: () => (this.replayTerrain ? null : this.store.voxels?.() ?? null), cell: largeWorldLightCell(dimensions, { tier: graphics.tier, max3DTextureSize: max3DTextureSize(renderer) }),
      } : lightOptions);
    } catch (error) {
      console.warn('[vb] voxel light volume unavailable; open-sky lighting', error);
      this.lightVolume = new OutdoorLightVolume();
    }
    this.conquest = meta?.conquest ? new ConquestWorld(this.scene, meta.conquest, {
      getBlock: visualBlock, lightUniforms: this.lightUniforms,
    }) : null;
    this.chunkStore = new ChunkStore(this.scene, this.atlas, visualBlock, visualDamage, dimensions, {
      lightUniforms: this.lightUniforms,
      edgeShading: graphics.edgeShading,
      plain: !!graphics.plainTerrain,
      mapId: meta?.id,
      streamRange: this.renderDistanceProfile.detail,
      rim: this.rim,
      castShadows: !!this.dynamicShadows,
      organic: graphics.organicShapes,
      shapeRadius: graphics.organicRadius,
      shapeAt: visualShape,
      shapesIn: visualShapesIn,
      foliage: graphics.foliageRadius > 0,
      meshPieces,
    });
    this.foliage = this.chunkStore.foliage ? new FoliageTufts(this.scene, this.chunkStore, {
      mapId: meta.id, radius: graphics.foliageRadius, lightUniforms: this.lightUniforms,
      receiveShadow: !!this.dynamicShadows,
    }) : null;
    this.lightUniforms.voxelSunMap.value = this.dynamicShadows ? 1 : 0;
    // Coping, security fence or guard rail on top of the drawn rim.
    this.boundaryDressing = this.rim ? new BoundaryDressing(this.scene, this.rim, visualBlock, {
      lightUniforms: this.lightUniforms, tier: graphics.tier,
    }) : null;
    this.grassTufts = new GrassTufts(this.scene, visualBlock, visualDamage, dimensions, {
      density: this.largeWorld ? graphics.grassDensity * LARGE_WORLD_TUFT_DENSITY : graphics.grassDensity,
      streaming: this.largeWorld, lightUniforms: this.lightUniforms, receiveShadow: !!this.dynamicShadows,
    });
    // An 8-bit target clips each channel at 1.0 on its own, which turns HDR
    // glowstone lime; LDR tiers keep emitters just inside the range.
    for (const kind of ['opaque', 'cutout', 'glass']) {
      const u = this.chunkStore.materials[kind].userData.terrainUniforms;
      if (u) u.terrainEmissive.value = graphics.hdr ? 1.7 : 0.4;
    }
    for (const fluid of [this.chunkStore.materials.water, this.chunkStore.materials.lava]) {
      fluid.uniforms.sunDir?.value.copy(this.sunDir);
    }

    this.mapDetails = meta?.id === 'nuketown' ? buildNuketownDetails()
      : meta?.id === 'minecraft_b5' ? buildMinecraftB5Details(meta, this.atlas)
        : meta?.id === 'waterworld' ? buildWaterworldDetails(meta, {
          getBlock: visualBlock, getBlockDamage: visualDamage, chunkStore: this.chunkStore,
          lightUniforms: this.lightUniforms, dimensions, tier: graphics.tier,
        })
          : meta?.id === 'bikini_bottom' ? buildBikiniBottomDetails(meta, visualBlock)
            : meta?.id === 'depot' ? buildDepotDetails(visualBlock, { lightUniforms: this.lightUniforms, tier: graphics.tier }) : null;
    if (this.mapDetails) this.scene.add(this.mapDetails.group);
    applyWaterPalette(palette);
    this.mapSigns = buildMapSigns(meta?.id, visualBlock);
    this.scene.add(this.mapSigns.group);
    this.mapLights = buildMapLights(meta?.id, visualBlock);
    this.scene.add(this.mapLights.group);
    // A large world with raw voxels starts its light bake here (its lamps are
    // known now): the worker classifies and bakes while this thread builds the
    // far terrain, the distant shell and the spawn chunks. ready() awaits it.
    // ready() hands the boot's yieldControl/isActive to it through _bakeHooks,
    // so a main-thread fallback (the worker failed) still slices and cancels.
    const hooks = this._bakeHooks = { yieldControl: null, isActive: null };
    this._lightBake = this.largeWorld && this.lightVolume.rawVoxels?.() ? this.bakeLight({
      yieldControl: () => (hooks.yieldControl ? hooks.yieldControl() : new Promise(resolve => setTimeout(resolve, 0))),
      isActive: () => !this._disposed && hooks.isActive?.() !== false,
    }) : null;
    // One degenerate triangle per terrain material, so shader warm-up links
    // the cutout/glass/fluid programs even when the spawn chunks have none.
    this.terrainWarmup = this.chunkStore.warmupGroup?.() || null;
    if (this.terrainWarmup) this.scene.add(this.terrainWarmup);
    // Frontier's far terrain and distant shell (~0.3 s of synchronous work)
    // are built by ready(), after the spawn chunks: a module worker posted to
    // only starts running once this thread yields.
    this.farTerrain = null;
    this._farTerrainOptions = isBattlefieldMap(meta?.id) ? {
      step: captureTerrainStep || this.renderDistanceProfile.terrainStep,
      silhouetteStep: this.renderDistanceProfile.silhouetteStep,
      groundHeight: Number.isFinite(meta?.groundLevel) ? meta.groundLevel : null,
      lightUniforms: this.lightUniforms,
      remap: mapSurface(meta?.id).remap,
      voxels: () => this.store.voxels?.() ?? null,
      ground: () => this._visualBlock.groundField?.() ?? null,
    } : null;
    this._visualBlock = visualBlock;
    // Distant skyline or horizon mountain ring (one merged draw) and the air (one points draw).
    // Frontier's airspace apron (the outer valley aircraft fly over) is its
    // own draw, between the map and the ranges that now stand beyond it.
    // Surface detail from Medium up, pines over its nearest woods on High/Ultra.
    const apron = mapApron(meta?.id, dimensions);
    this.backdrop = buildMapBackdrop(palette, dimensions, { airspace: apron?.limit ?? 0 });
    if (this.backdrop) this.scene.add(this.backdrop.group);
    this.apron = apron ? buildAirspaceApron(palette, apron, dimensions, {
      detail: graphics.tier !== 'low', trees: graphics.tier === 'high' || graphics.tier === 'ultra',
    }) : null;
    if (this.apron) this.scene.add(this.apron.group);
    this.ambience = buildMapAmbience(palette, {
      graphics, lightUniforms: this.lightUniforms,
      floorY: palette.ambience?.floor ?? (palette.backdrop?.ground ?? 14) + 1,
    });
    if (this.ambience) this.scene.add(this.ambience.points);

    // The dome's ground haze takes the live fog colour, so distant geometry
    // melts into the sky behind it.
    this.skyUpdate = installSky(this.scene, palette, dimensions, { detail: graphics.tier !== 'low' });

    this.ladderVisuals = buildLadderVisuals(mapMeta || storeRef.meta || null);
    if (this.ladderVisuals) this.scene.add(this.ladderVisuals.group);
    // Whole cells on purpose: the rule (ladderSupported) counts cells, and ladder
    // support columns are never shaped.
    this._ladderSolid = (x, y, z) => isSolidBlock(this.store.getBlock(x, y, z));
    refreshLadderSupport(this.ladderVisuals, this._ladderSolid);
    this.siteMarkers = new SiteMarkers((mapMeta || storeRef.meta || null)?.sites);
    this.scene.add(this.siteMarkers.group);
    this.tttSupplies = new TttSupplyView();
    this.scene.add(this.tttSupplies.group);
    this.tttCorpses = new TttCorpseView();
    this.scene.add(this.tttCorpses.group);
    this.tttWeapons = new TttWeaponView();
    this.scene.add(this.tttWeapons.group);
    this.tttTraps = new TttTrapView();
    this.scene.add(this.tttTraps.group);
    this.powerups = new PowerupView();
    this.scene.add(this.powerups.group);
    // Blob contact shadows (one draw) and character lighting from the light volume.
    this.contactShadows = new ContactShadows(visualBlock, { strength: this.dynamicShadows ? 0.95 : 1 });
    this.scene.add(this.contactShadows.mesh);
    bindCharacterLight(this.lightUniforms);
    this.characterRoots = [this.tttWeapons.group, this.tttCorpses.group];
    this.nearCharacterRoots = [];        // take the camera probe like the viewmodel (own body)
    if (this.dynamicShadows) {
      // Corpses and dropped guns are avatar-grade part lists: one silhouette per joint.
      for (const group of [this.tttWeapons.group, this.tttCorpses.group]) this.dynamicShadows.addCasterRoot(group, { coarse: true });
      for (const group of [this.tttSupplies.group, this.bastion?.group, this.conquest?.group]) this.dynamicShadows.addCasterRoot(group);
      for (const group of [this.mapDetails?.group, this.ladderVisuals?.group]) this.dynamicShadows.addStaticRoot(group);
    }
    const walk = installSceneWalk(this.scene);
    this.releaseFarFog = configureSceneFarFog(this.scene, this.renderDistanceProfile, walk);
    this.releaseCasters = this.dynamicShadows ? walk.castFor(renderer) : null;
  }

  /**
   * Bind the large-world far fade to everything added to the scene since the
   * map loaded (vehicles, particles, effects). Call right before shader
   * warm-up so the warmed programs are the ones the first frame uses.
   * Returns the number of materials that changed.
   */
  syncFarFog() {
    return this.releaseFarFog?.sync?.() ?? 0;
  }

  /**
   * The pristine template a V3 map frame names (inline, or from `resolveTemplate(fingerprint)`, the map
   * cache) as a read-only world for `buildMeshPieces`; null for plain map bytes, an unavailable template
   * or a malformed one (the caller then builds from the live world). The client's own state keeps no
   * template (its template accessors fall back to the live cell), so this is the one decode of it
   * (about 15 ms and one transient 47 MB array on a battlefield).
   */
  static templateWorld(mapBytes, resolveTemplate = null) {
    try {
      if (!isMapFrame(mapBytes)) return null;
      const frame = parseMapFrame(mapBytes);
      const template = frame.template || resolveTemplate?.(frame.fingerprint) || null;
      return template ? templateWorld(deserializeBlocks(template)) : null;
    } catch (error) {
      console.warn('[vb] map template unreadable for mesh pieces', error);
      return null;
    }
  }

  /**
   * The mesh pieces of a map, built once per world for the WorldView constructor (null when the tier or
   * the map has none, or `isActive` turned false while it was slicing). `world` needs getBlock, shapeAt,
   * shapesIn and dimensions (the live world object, not the bare getBlock closure the store gets); with
   * `mapBytes` (the join's V3 frame) the pieces are built from its pristine template instead (templateWorld).
   * `yieldControl` (the boot's frame yield, as in ready()) is awaited between slices of about 16 ms.
   * Pieces are cosmetic: a failing build leaves the plain mesh and a warning, unless `strict` (captures).
   */
  static async buildMeshPieces(world, mapId, graphics, {
    param = null, wound = 'cell', mapBytes = null, resolveTemplate = null, yieldControl = null, isActive = null, strict = false,
  } = {}) {
    const tier = meshPieceTier(graphics, mapId, param);
    if (!tier) return null;
    try {
      const source = (mapBytes && WorldView.templateWorld(mapBytes, resolveTemplate)) || world;
      const store = await buildMeshPiecesAsync(source, mapId, {
        tier, only: meshPieceKeys(param), wound, yieldControl, isActive,
      });
      if (store && store.tier === undefined) store.tier = tier;   // what stats and captures report
      return store ?? null;
    } catch (error) {
      if (strict) throw error;
      console.warn('[vb] mesh pieces unavailable; plain voxel mesh', error);
      return null;
    }
  }

  /** Builds every initial chunk column; resolves when the world is renderable. */
  async ready(options) {
    // A large world bakes its light in a worker while the main thread meshes;
    // the meshes only read the light volume through shared uniforms.
    if (options) {
      this._bakeHooks.yieldControl = options.yieldControl || null;
      this._bakeHooks.isActive = options.isActive || null;
    }
    const light = this._lightBake || this.bakeLight(options);
    // Live boots mesh the spawn area only; the rest streams in during play.
    if (options) await buildInitialMesh(this.chunkStore, { radius: SPAWN_MESH_RADIUS, sliceMs: 16, ...options });
    else this.chunkStore.buildAll();
    try { performance.mark('vb:join:mesh'); } catch { /* no User Timing */ }
    if (this._disposed || (options && options.isActive?.() === false)) return this;
    this.buildFarTerrain();
    try { performance.mark('vb:join:far'); } catch { /* no User Timing */ }
    await light;
    if (this._disposed || (options && options.isActive?.() === false)) return this;
    try { performance.mark('vb:join:light'); } catch { /* no User Timing */ }
    bindVoxelLightVolume(this.lightUniforms, this.lightVolume, { ...this.palette.light, adaptation: !!this.graphics?.hdr });
    this.farTerrain?.syncChunks(this.chunkStore);
    this.grassTufts.build();
    // Streamed tufts for every initial chunk near the view, then two chunks a frame.
    this.grassTufts.syncChunks(this.chunkStore, { budget: Infinity });
    // Leaf tufts nearest the view at once, the rest a few chunks a frame.
    this.foliage?.syncChunks(32);
    this._ready = true;
    return this;
  }

  /** Drop the terrain warm-up meshes once the shaders are linked (idempotent). */
  releaseShaderWarmup() {
    const group = this.terrainWarmup;
    if (!group) return;
    this.terrainWarmup = null;
    group.removeFromParent();
    for (const mesh of group.children) mesh.geometry?.dispose();
  }

  /** Frontier's far terrain and distant shell over the current voxels (once). */
  buildFarTerrain() {
    if (this.farTerrain || !this._farTerrainOptions || this._disposed) return this.farTerrain;
    this.farTerrain = new FarTerrain(this.scene, this._visualBlock, this.dimensions, this._farTerrainOptions);
    this._farTerrainOptions = null;
    return this.farTerrain;
  }

  /** Bake the light volume: large worlds off the main thread, else in place. */
  async bakeLight(options = null) {
    const volume = this.lightVolume;
    try {
      if (this.largeWorld && typeof volume.buildAsync === 'function') {
        await volume.buildAsync({ yieldControl: options?.yieldControl || null, isActive: options?.isActive || (() => true) });
      } else volume.build();
    } catch (error) {
      console.warn('[vb] light bake failed; open-sky lighting', error);
      volume.dispose();
      this.lightVolume = new OutdoorLightVolume();
      this.lightVolume.build();
    }
    return this.lightVolume;
  }

  /**
   * Batched block updates from the snapshot loop / 'block' events.
   * Each entry is {x,y,z,v}; dirty chunks remesh within the per-frame budget.
   */
  applyDeltas(deltas) {
    if (this._disposed) return;
    if (this.replayTerrain) {
      this.rememberReplayDeltas(deltas);
      return;
    }
    this.rebuildDeltas(deltas);
  }

  rebuildDeltas(deltas) {
    for (let i = 0; i < deltas.length; i++) {
      const d = deltas[i];
      this.chunkStore.applyBlockDelta(d.x, d.y, d.z, d.v);
      this.grassTufts.applyBlockDelta(d.x, d.y, d.z, d.v);
    }
    this.farTerrain?.applyDeltas(deltas);
    this.conquest?.applyDeltas(deltas);
    this.boundaryDressing?.applyDeltas(deltas);
    this.mapDetails?.applyDeltas?.(deltas);
    this.lightVolume.applyDeltas(deltas);
    if (deltas.length) {
      refreshLadderSupport(this.ladderVisuals, this._ladderSolid, deltas);
      this.contactShadows.invalidate();
      this.mapSigns.refresh();
      const lit = this.mapLights.stats.visible;
      this.mapLights.refresh();
      if (this.mapLights.stats.visible !== lit) this.lightVolume.touchEmitters(this.mapLights.emitters());
    }
  }

  rememberReplayDeltas(deltas) {
    for (const d of deltas) this.replayTouched.set(`${d.x},${d.y},${d.z}`, d);
  }

  setReplayTerrain(terrain) {
    if (terrain === this.replayTerrain) return;
    this.replayTerrain = terrain;
    this.rememberReplayDeltas(terrain?.changed || []);
    this.rebuildDeltas([...this.replayTouched.values()]);
    // A replay frame must show the recorded state before it is rendered.
    this.chunkStore.update(Infinity);
    this.chunkStore.ground?.upload(this.renderer);
    this.farTerrain?.flush();
    this.grassTufts.flush();
    this.foliage?.flush();
    this.lightVolume.flush();
    if (!terrain) this.replayTouched.clear();
  }

  updateReplayTerrain(deltas) {
    if (!this.replayTerrain || !deltas.length) return;
    this.rememberReplayDeltas(deltas);
    this.rebuildDeltas(deltas);
    this.chunkStore.update(Infinity);
    this.chunkStore.ground?.upload(this.renderer);
    this.farTerrain?.flush();
    this.grassTufts.flush();
    this.foliage?.flush();
    this.lightVolume.flush();
  }

  /**
   * Straight-through shared DDA cast against the CURRENT store. The store's
   * getter carries its shaped cells, so a ray passes their empty parts; a hit
   * inside one also gets `fill` (its solid share 0..1), by which a camera boom
   * looks past slender parts.
   * @returns {{x,y,z,nx,ny,nz,t}|null} shared/raycast hit shape.
   */
  pickCameraRay(origin, dir, maxDist) {
    const getBlock = this.store.getBlock;
    const hit = raycastVoxels(
      getBlock,
      origin.x, origin.y, origin.z,
      dir.x, dir.y, dir.z,
      maxDist,
    );
    if (hit?.sub) hit.fill = getBlock.shapeAt(hit.x, hit.y, hit.z).fill;
    return hit;
  }

  /**
   * Same cast but only SOLID blocks stop it (water, lava, ghost blocks are
   * passed), matching the server's projectile cast (ctx.solidAt = isSolidBlock).
   */
  pickSolidRay(origin, dir, maxDist) {
    return raycastVoxels(
      solidFrom(this.store.getBlock, isSolidBlock),
      origin.x, origin.y, origin.z,
      dir.x, dir.y, dir.z,
      maxDist,
    );
  }

  setMatch(match, serverNow) { this.bastion?.sync(match, undefined, serverNow); this.conquest?.sync(match); this.tttWeapons.sync(match?.weaponPickups || []); this.tttCorpses.sync(match?.corpses || []); this.tttSupplies.sync([...(match?.weaponPickups||[]).filter(p=>p.grenade),...(match?.c4||[])]); }

  setGameMode(mode) {
    this.siteMarkers.setMode(mode);
    this.conquest?.setMode(mode);
  }

  /** The local player's team: Conquest flags switch to own-blue / enemy-orange. */
  setViewerTeam(team) {
    this.conquest?.setViewerTeam(team);
  }

  setPowerups(rows) {
    this.powerups.sync(rows);
  }

  /** Groups whose lit materials take character lighting (avatars, own body, viewmodel). */
  addCharacterRoots(...roots) {
    for (const root of roots) if (root && !this.characterRoots.includes(root)) this.characterRoots.push(root);
  }

  /**
   * Character roots lit by the camera probe instead of their own position (the
   * first-person body). Anything parented to the render camera, such as the
   * viewmodel, is near already.
   */
  addNearCharacterRoots(...roots) {
    this.addCharacterRoots(...roots);
    for (const root of roots) if (root && !this.nearCharacterRoots.includes(root)) this.nearCharacterRoots.push(root);
  }

  /**
   * Just before the render: patch character materials, feed the camera light
   * probe and rebuild the contact blobs. `frame` is a reused object:
   * { camera, dt, roster, bodyPosition } (contact-shadows.js).
   */
  presentCharacters(frame) {
    presentCharacterFrame(this, frame);
  }

  /** Call with the authoritative player/vehicle position before ready(). */
  setViewPosition(position) {
    if (this._disposed) return;
    this.chunkStore.setViewPosition(position, { ensureNear: !!this._ready });
  }

  /** Per-frame tick: drains the chunk remesh budget and drifts the clouds. */
  update(dt, camera = null, { targetFps = 0 } = {}) {
    if (this._disposed) return;
    if (camera && dt > 0) {
      const at = performance.now();
      if (this.lastDetailFrameAt != null) this.chunkStore.updateStreamingRange((at - this.lastDetailFrameAt) / 1000, { targetFps });
      this.lastDetailFrameAt = at;
    }
    if (camera) this.setViewPosition(camera.position);
    this.chunkStore.update();
    this.chunkStore.ground?.upload(this.renderer);
    this.farTerrain?.syncChunks(this.chunkStore);
    this.farTerrain?.update();
    this.grassTufts.syncChunks(this.chunkStore);
    this.grassTufts.update(dt);
    this.foliage?.syncChunks();
    this.lightVolume.update(typeof performance !== 'undefined' ? performance.now() : 0);
    if (camera) updateViewExposure(this.lightUniforms, this.lightVolume, camera.position, dt);
    tickFluidMaterials(dt);
    this.skyUpdate(dt);
    this.ambience?.update(dt);
    this.powerups.update(dt);
    this.bastion?.update(dt);
    this.conquest?.update(dt, camera);
    this.mapDetails?.update?.(dt);
    this.tttTraps.update(this.tttTrapClock = (this.tttTrapClock || 0) + dt);
  }

  dispose() {
    if (this._disposed) return;
    this._disposed = true;
    this._ready = false;
    this.replayTerrain = null;
    this.replayTouched.clear();
    this.meshPieces = null;
    this.releaseFarFog?.();
    this.releaseCasters?.();
    this.releaseShaderWarmup();
    this.chunkStore.dispose();
    this.farTerrain?.dispose();
    this.grassTufts.dispose();
    this.foliage?.dispose();
    this.bastion?.dispose();
    this.conquest?.dispose();
    this.boundaryDressing?.dispose();
    if (this.ladderVisuals) {
      this.scene.remove(this.ladderVisuals.group);
      this.ladderVisuals.mesh.dispose();
      this.ladderVisuals.geometry.dispose();
      this.ladderVisuals.material.dispose();
      this.ladderVisuals.group.clear();
      this.ladderVisuals = null;
    }
    if (this.mapDetails) {
      this.scene.remove(this.mapDetails.group);
      this.mapDetails.dispose();
      this.mapDetails = null;
    }
    this.siteMarkers.dispose();
    this.powerups.dispose();
    this.tttWeapons.dispose();
    this.tttTraps.dispose();
    this.tttCorpses.dispose();
    this.tttSupplies.dispose();
    this.mapSigns.dispose();
    this.mapLights.dispose();
    this.skyUpdate.dispose();
    this.backdrop?.dispose();
    this.apron?.dispose();
    this.ambience?.dispose();
    this.atlas.dispose();
    this.contactShadows.dispose();
    releaseCharacterLight(this.lightUniforms);
    this.characterRoots.length = 0;
    this.nearCharacterRoots.length = 0;
    this.lightVolume.dispose();
    this.lightUniforms._fallback.dispose();
    this.environment?.dispose();
    this.dynamicShadows?.dispose();
  }
}
