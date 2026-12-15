// Bounded hit confirmations, material-aware voxel debris, and block shatter FX.
// Debris is lit like the world (sun, sky, block light, blast lights); hot sparks
// and glints are additive streaks in their own batch.
import { footstepMaterial } from '../audio/footsteps.js';
import { pickaxeDigMaterial, pickaxeMaterial } from '../audio/pickaxe.js';
import { DEFAULT_BLOCK_TILES, faceTile, mapSurface, tileColor } from '../engine/atlas.js';
import { CHIP_HALF, VoxelBreakFx } from '../fx/voxel-break.js';
import { surfaceAbove } from '../engine/shape-mesh.js';
import { characterLightUniforms } from '../engine/character-light.js';
import { FACE_SHADE } from '../engine/chunks.js';
import { patchVoxelLitMaterial } from '../engine/voxel-light.js';
import * as THREE from '../vendor/three.module.js';
import { FLUID_BLOCKS, GLASS, LEAVES, MC_GHOST_SOLID, MC_GLASS, MC_LEAVES, PINE_LEAVES, isSolidBlock } from '../../../shared/world/blocks.js';
import { getMapDimensions } from '../../../shared/world/dimensions.js';
import { pointSolid, solidFrom } from '../../../shared/world/voxel-shapes.js';
import { solidPoint } from '../../../shared/world/ground-field.js';
import { freeOldestIndex, hideInstance, makeImpactCrossGeometry } from './instancing.js';

const TAU = Math.PI * 2;
const IMPACT_POOL_SIZE = 40;
const PARTICLE_POOL_SIZE = 512;
const STAR_POOL_SIZE = 96;
const WALL_DUST_RANGE_SQ = 160 ** 2;
const BLAST_DEBRIS_RANGE_SQ = 180 ** 2;
// IRON PICK block contact: a few chips per dig hit, a block-filling burst on the break.
export const MINE_HIT_PARTICLES = 6;
export const MINE_BREAK_PARTICLES = 32;
export const CRIT_STARS = 14;
export const BACKSTAB_STARS = 18;

/** Debris tint per block id (sRGB hex); unknown ids fall back to 0x999999. */
export const BLOCK_TINTS = Object.freeze({
  1: 0x6da34d,
  2: 0x7a5a3a,
  3: 0x8a8f94,
  4: 0xd8c690,
  5: 0x4b3621,
  6: 0x4c7a3a,
  7: 0xb8bcc0,
  8: 0xffd76a,
  9: 0xff8c1a,
  10: 0xb08a5a,
  11: 0xcfe8f5,
  12: 0xcfd3d6,
  13: 0xb5723a,
  14: 0xa8543e,
  15: 0xe6c665,
  16: 0x76aaa5,
  17: 0x444b54,
  18: 0x716052,
  19: 0xe5b537,
  20: 0xb74538,
  // Dust / desert sandstone and bedrock materials.
  21: 0xb89f77, 22: 0xccba9a, 23: 0xa0845a, 24: 0xaca08a, 25: 0xdcd1b4,
  26: 0x63848d, 27: 0x6a6b45, 28: 0x54442d, 29: 0x31363d,
  // Minecraft B5 materials.
  36: 0x689e42, 37: 0x79583c, 38: 0x7d7d7d, 39: 0x848484, 40: 0x6b8a52, 41: 0xdbd2a0,
  42: 0x847e7c, 43: 0x9ea4b0, 44: 0x685232, 45: 0x2e6e20, 46: 0xad8a54, 47: 0xb6d4e4,
  48: 0x96483a, 49: 0xad8a54, 50: 0xe4e4e4, 51: 0xb02e28, 52: 0xd6d6d6, 53: 0xf6ce3e,
  54: 0x60ded6, 55: 0x7d7d7d, 56: 0x5a5a5a, 57: 0x180e24, 58: 0x743430, 59: 0xe8be5c,
  60: 0xf6f8fc, 61: 0x5e9436, 62: 0x986a34, 63: 0x848484, 64: 0x846240, 65: 0xc42e28,
  // Waterworld and Bastion barricade materials.
  79: 0x6da8d5, 80: 0xd4d8db, 81: 0xb3aa9a, 82: 0x2975de, 83: 0xedc32b, 84: 0xa3acb6, 85: 0x756848,
  // Bikini Bottom materials.
  86: 0xe8dcb0, 87: 0xe87a8c, 88: 0xf0a030, 89: 0x3f9a4a, 90: 0x2f6f3a,
  91: 0x7d93a6, 92: 0x8a5a3c, 93: 0x6b5238, 94: 0x5d6b70, 95: 0x9fb4c0,
  // Conquest (Frontier / Redrock / Ironfjord) terrain, forest and village materials.
  96: 0x767e3a, 97: 0x9f8d4c, 98: 0xba9751, 99: 0x574532, 100: 0x3c352f,
  101: 0xa29c92, 102: 0x74512d, 103: 0x264e31, 104: 0xc9c5b8, 105: 0xdfd7c3,
  106: 0xa95130, 107: 0x6b6963, 108: 0x715032, 109: 0x8b8f8f, 110: 0x55342a,
  // Caldera's lava crust.
  111: 0xc4561c,
  // Citadel's outer ward ground materials.
  112: 0x767e3a, 113: 0x9f8d4c, 114: 0x745338, 115: 0xa29c92,
  // Harbor's translucent roof lights.
  116: 0xc6d8d0,
});

// `self` is the share of a particle's colour that ignores scene light. Blood keeps
// most of it: it is a hit confirmation and has to read in shade too.
const NORMAL_IMPACT_PARTICLES = Object.freeze({
  speed: 2.2, gravity: 14, size: 1.5, life: 0.42, softness: true, self: 0.75,
});
const HEAD_IMPACT_PARTICLES = Object.freeze({
  speed: 2.7, gravity: 14, size: 1.65, life: 0.46, softness: true, self: 0.75,
});
const DEBRIS_SELF = 0.1;
const METAL_PARTICLES = Object.freeze({
  speed: 5, gravity: 18, size: 1.05, life: 0.32, sparks: true,
});
// Spark width per metre of view distance, so a distant hit stays about a pixel wide.
const SPARK_MIN_WIDTH = 0.0022;
// `debris` fragments are irregular, mostly crumbs with a few chunks, tumble and
// come to rest; `thin` flattens them into shards.
const GLASS_PARTICLES = Object.freeze({
  speed: 3, size: 1.1, life: 0.55, debris: true, self: 0.35,
});
const DUST_PARTICLES = Object.freeze({
  speed: 1.8, size: 1.15, life: 0.55, debris: true,
});
const PUFF_PARTICLES = Object.freeze({
  speed: 1.8, gravity: 16, size: 1, life: 0.5, softness: true, self: 0.45,
});
const GLINT_PARTICLES = Object.freeze({
  speed: 0.4, gravity: 0, size: 3, life: 0.16, spriteGlint: true,
});
// The strike flash of a bullet on steel.
const STRIKE_PARTICLES = Object.freeze({ ...GLINT_PARTICLES, size: 2.8, life: 0.11 });
// Minecraft terrain particles: small unspun squares of the block colour that
// keep their shade, drift under air drag, fall at 16 m/s² and settle on floors.
const BLOCK_PARTICLES = Object.freeze({
  speed: 1.4, gravity: 16, size: 1.3, life: 0.9, blocky: true,
});
// Minecraft crit sparkle: a pale pixel star bursting out and braking hard.
const CRIT_TINT = 0xf4f1e6, BACKSTAB_TINT = 0xd8243c;

// Eight corners of the shared chip, as a share of the cube's half-size. Pushing
// them in and out turns the cube into an irregular broken fragment.
const CHIP_CORNERS = [1.12, 0.74, 0.9, 1.08, 0.8, 1.1, 0.96, 0.72];

// Keep grain attached while a fragment spins. The glass taper and slight
// twist of sheet metal use the same eight corners and the same draw call.
const chipVertex = `
#include <begin_vertex>
float surface = chipLook.z, grain = chipLook.w;
vChipSurface = vec4( position * 102.0 + grain * 17.0, surface );
if ( surface < 0.5 ) {
  transformed += chipJitter * ( 1.0 - chipLook.x );
} else {
  transformed += chipJitter * ( 0.27 + grain * 0.63 );
  transformed.x += position.z * ( grain - 0.5 ) * 0.43;
  if ( surface > 2.5 && surface < 3.5 && position.x > 0.0 ) transformed.z *= 0.1 + grain * 0.22;
  if ( surface > 3.5 ) transformed.y += sign( position.x ) * position.z * 0.49;
}`;

const chipFragment = `
outgoingLight = mix( outgoingLight, diffuseColor.rgb, vChipSelf );
float surface = vChipSurface.w;
if ( surface > 0.5 && surface < 2.5 ) {
  // Local pixel grain for split stone, much longer fibres along timber.
  vec3 cells = floor( vChipSurface.xyz * ( surface > 1.5 ? vec3( 0.25, 1.1, 1.1 ) : vec3( 1.0 ) ) );
  vec3 p = fract( cells * vec3( 0.1031, 0.1030, 0.0973 ) );
  p += dot( p, p.yzx + 33.33 );
  outgoingLight *= 0.79 + fract( ( p.x + p.y ) * p.z ) * 0.38;
} else if ( surface > 2.5 ) {
  vec3 eye = normalize( vViewPosition );
  float rim = pow( 1.0 - saturate( dot( eye, normal ) ), 3.0 );
  outgoingLight += vec3( 0.25, 0.37, 0.46 ) * rim;
  #if NUM_DIR_LIGHTS > 0
    vec3 halfVector = normalize( eye + directionalLights[0].direction );
    float glint = pow( saturate( dot( halfVector, normal ) ), 38.0 );
    outgoingLight += directionalLights[0].color * glint * 0.42;
  #endif
}
#include <opaque_fragment>`;

/** Per-vertex offset from cube to fragment; equal corners move together, so faces stay closed. */
function chipJitterAttribute(position) {
  const jitter = new Float32Array(position.count * 3);
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i), y = position.getY(i), z = position.getZ(i);
    const corner = (x > 0 ? 1 : 0) + (y > 0 ? 2 : 0) + (z > 0 ? 4 : 0);
    const k = CHIP_CORNERS[corner] - 1;
    jitter[i * 3] = x * k + CHIP_HALF * ((corner % 3) - 1) * 0.3;
    jitter[i * 3 + 1] = y * k;
    jitter[i * 3 + 2] = z * k - CHIP_HALF * ((corner % 4) - 1.5) * 0.2;
  }
  return new THREE.BufferAttribute(jitter, 3);
}

/**
 * Fragment colour of a block: the mean of the texture on the broken face, after
 * the map's tile remap and, where given, its place-based `skin` (tile => tile)
 * (BLOCK_TINTS for blocks without a texture).
 */
export function debrisTint(blockType, face = 0, remap = null, skin = null, sides = null) {
  const type = MC_GHOST_SOLID[blockType] ?? blockType;
  if (DEFAULT_BLOCK_TILES[type]) {
    let tile = faceTile(type, face);
    tile = remap?.[tile] ?? tile;
    if (sides && face !== 2 && face !== 3) tile = sides[tile] ?? tile;
    const color = tileColor(skin ? skin(tile) : tile);
    if (color) return color;
  }
  return BLOCK_TINTS[type] || 0x999999;
}

// Where a blast looks for the material it dug into: below first, then walls and ceiling.
const BLAST_PROBES = Object.freeze([
  [0, -0.4, 0], [0, -1.4, 0], [0.5, 0, 0], [-0.5, 0, 0], [0, 0, 0.5], [0, 0, -0.5], [0, 0.5, 0],
]);

/** Impact bank (glass/wood/metal/stone). Wood and metal come from the footstep material
 * table so every surface cue agrees; foliage snaps like wood rather than thudding like stone. */
export function blockSoundFor(type) {
  type = MC_GHOST_SOLID[type] ?? type;
  if (type === GLASS || type === MC_GLASS) return 'glass';
  if (type === LEAVES || type === MC_LEAVES || type === PINE_LEAVES) return 'wood';
  const surface = footstepMaterial(type);
  return surface === 'wood' || surface === 'metal' ? surface : 'stone';
}

/** Keep the full surface for sound. Only the particle and collapse code needs
 * the four coarse groups above. The audio bank can group surfaces as needed. */
export function bulletSurfaceFor(type) {
  return FLUID_BLOCKS.has(type) ? 'water' : pickaxeDigMaterial(type);
}

/** Flat 5x5-pixel plus with a hollow-free centre: the crit sparkle silhouette, unit size. */
function makePixelStarGeometry() {
  const u = 0.2, rects = [[-u / 2, -2.5 * u, u, 5 * u], [-2.5 * u, -u / 2, 5 * u, u],
    [-1.5 * u, -1.5 * u, u, u], [0.5 * u, 0.5 * u, u, u], [-1.5 * u, 0.5 * u, u, u], [0.5 * u, -1.5 * u, u, u]];
  const positions = [];
  for (const [x, y, w, h] of rects) {
    positions.push(x, y, 0, x + w, y, 0, x + w, y + h, 0, x, y, 0, x + w, y + h, 0, x, y + h, 0);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  return geometry;
}

export class ImpactFX {
  /** `rim`: the map's drawn shell rim; hits on its hidden courses throw no debris into the open air. */
  constructor(scene, camera, worldGetBlockFn, mapId = null, rim = null) {
    this.rim = rim;
    // The map's tile remap and place skins, so fragments match what the terrain actually draws.
    const surface = mapSurface(mapId);
    this.remap = surface.remap;
    this.sides = surface.sides;
    this.zone = surface.zone;
    this.dimensions = getMapDimensions(mapId);
    this.scene = scene;
    this.camera = camera;
    this.getBlockFn = worldGetBlockFn || (() => 0);
    this._solidAt = solidFrom(this.getBlockFn, isSolidBlock);
    this.particlesSpawned = 0;
    this.breaks = new VoxelBreakFx(this);
    this._disposed = false;

    this._m4 = new THREE.Matrix4();
    this._q = new THREE.Quaternion();
    this._v = new THREE.Vector3();
    this._s = new THREE.Vector3();
    this._col = new THREE.Color();
    this._e = new THREE.Euler();
    this._dir = new THREE.Vector3();
    this._forward = new THREE.Vector3(0, 0, 1);

    const particleGeometry = new THREE.BoxGeometry(CHIP_HALF * 2, CHIP_HALF * 2, CHIP_HALF * 2);
    // Pickaxe and collapse chips stay little blocks with the terrain's fixed
    // per-face shade (BoxGeometry faces run +X -X +Y -Y +Z -Z, four vertices
    // each, exactly the FACE_SHADE order). Every other particle is a broken
    // fragment. The shared instance attribute carries blocky weight, self
    // light, fracture surface and grain seed in one fixed shader program.
    const chipShade = new Float32Array(particleGeometry.attributes.position.count * 3);
    for (let i = 0; i < chipShade.length / 3; i++) chipShade.fill(FACE_SHADE[(i >> 2) % 6], i * 3, i * 3 + 3);
    particleGeometry.setAttribute('color', new THREE.BufferAttribute(chipShade, 3));
    particleGeometry.setAttribute('chipJitter', chipJitterAttribute(particleGeometry.attributes.position));
    this.partShade = new THREE.InstancedBufferAttribute(new Float32Array(PARTICLE_POOL_SIZE * 4), 4);
    particleGeometry.setAttribute('chipLook', this.partShade);
    const particleMaterial = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
    particleMaterial.onBeforeCompile = (shader) => {
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nattribute vec4 chipLook;\nattribute vec3 chipJitter;\nvarying float vChipSelf;\nvarying vec4 vChipSurface;')
        .replace('#include <color_vertex>', [
          'vColor = vec3( 1.0 );',
          'vColor *= mix( vec3( 1.0 ), color, chipLook.x );',
          '#ifdef USE_INSTANCING_COLOR',
          '  vColor *= instanceColor.xyz;',
          '#endif',
          'vChipSelf = chipLook.y;',
        ].join('\n'))
        .replace('#include <begin_vertex>', chipVertex);
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying float vChipSelf;\nvarying vec4 vChipSurface;')
        .replace('#include <opaque_fragment>', chipFragment);
    };
    patchVoxelLitMaterial(particleMaterial, characterLightUniforms, 'vb-debris-chip');
    this.partMesh = new THREE.InstancedMesh(
      particleGeometry, particleMaterial, PARTICLE_POOL_SIZE,
    );
    this.partMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.partMesh.frustumCulled = false;
    this.parts = new Array(PARTICLE_POOL_SIZE);
    this._partCount = 0;
    this.partMesh.count = 0;
    this.partMesh.visible = false;
    for (let i = 0; i < PARTICLE_POOL_SIZE; i++) {
      this.parts[i] = { active: false };
      hideInstance(this.partMesh, i);
      this.partMesh.setColorAt(i, this._col.setHex(0xffffff));
    }
    scene.add(this.partMesh);

    const impactMaterial = () => new THREE.MeshBasicMaterial({
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      depthTest: true,
      side: THREE.DoubleSide,
      toneMapped: false,
    });
    // Sparks and glints: tapered additive streaks, packed fresh every update.
    // Same program as the impact cues.
    const sparkMaterial = impactMaterial();
    sparkMaterial.forceSinglePass = true;
    this.sparkMesh = new THREE.InstancedMesh(new THREE.OctahedronGeometry(0.5, 0), sparkMaterial, PARTICLE_POOL_SIZE);
    this.sparkMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.sparkMesh.frustumCulled = false;
    this.sparkMesh.renderOrder = 8;
    for (let i = 0; i < PARTICLE_POOL_SIZE; i++) this.sparkMesh.setColorAt(i, this._col.setHex(0xffffff));
    this.sparkMesh.count = 0;
    this.sparkMesh.visible = false;
    scene.add(this.sparkMesh);

    // Crit stars: a flat pixel-plus that faces the camera.
    this.starsSpawned = 0;
    this.starMesh = new THREE.InstancedMesh(makePixelStarGeometry(), new THREE.MeshBasicMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide, toneMapped: false,
    }), STAR_POOL_SIZE);
    this.starMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.starMesh.frustumCulled = false;
    this.starMesh.renderOrder = 9;
    this.stars = new Array(STAR_POOL_SIZE);
    this._starCount = 0;
    this._starFree = 0;
    this.starMesh.count = 0;
    this.starMesh.visible = false;
    for (let i = 0; i < STAR_POOL_SIZE; i++) {
      this.stars[i] = { active: false };
      hideInstance(this.starMesh, i);
      this.starMesh.setColorAt(i, this._col.setHex(0xffffff));
    }
    scene.add(this.starMesh);

    this.impactCoreMesh = new THREE.InstancedMesh(
      new THREE.IcosahedronGeometry(1, 1), impactMaterial(), IMPACT_POOL_SIZE,
    );
    this.impactRingMesh = new THREE.InstancedMesh(
      new THREE.RingGeometry(0.78, 1, 24), impactMaterial(), IMPACT_POOL_SIZE,
    );
    this.impactCrossMesh = new THREE.InstancedMesh(
      makeImpactCrossGeometry(), impactMaterial(), IMPACT_POOL_SIZE,
    );
    this.impactMeshes = [
      this.impactCoreMesh, this.impactRingMesh, this.impactCrossMesh,
    ];
    this.impacts = new Array(IMPACT_POOL_SIZE);
    this.impactCursor = 0;
    this._impactCount = 0;
    for (const mesh of this.impactMeshes) {
      mesh.count = 0;
      mesh.visible = false;
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.frustumCulled = false;
      mesh.renderOrder = 8;
      scene.add(mesh);
    }
    for (let i = 0; i < IMPACT_POOL_SIZE; i++) {
      this.impacts[i] = {
        active: false, t: 0, life: 0.28,
        x: 0, y: 0, z: 0, hs: false, rot: 0,
      };
      for (const mesh of this.impactMeshes) {
        hideInstance(mesh, i);
        mesh.setColorAt(i, this._col.setRGB(1, 1, 1));
      }
    }
  }

  /** evHit: {vx,vy,vz, hs?, dmg?} */
  impact(evHit) {
    if (this._disposed) return;
    const x = evHit && Number(evHit.vx);
    const y = evHit && Number(evHit.vy);
    const z = evHit && Number(evHit.vz);
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) return;

    const hs = !!evHit.hs;
    const idx = this.impactCursor;
    this.impactCursor = (idx + 1) % IMPACT_POOL_SIZE;
    const cue = this.impacts[idx];
    if (!cue.active) this._impactCount++;
    cue.active = true;
    cue.t = 0;
    cue.life = hs ? 0.36 : 0.28;
    cue.x = x;
    cue.y = y;
    cue.z = z;
    cue.hs = hs;
    cue.rot = idx * 2.399963229728653;
    this._updateImpactCue(idx, cue, 0);
    for (const mesh of this.impactMeshes) {
      mesh.count = Math.max(mesh.count, idx + 1);
      mesh.visible = true;
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }

    this.spawnParticles(
      x, y, z,
      hs ? 8 : 5,
      hs ? 0x7a1b32 : 0x5e1620,
      hs ? HEAD_IMPACT_PARTICLES : NORMAL_IMPACT_PARTICLES,
    );
  }

  _updateImpactCue(idx, cue, u) {
    const fade = 1 - u;
    const ease = 1 - (1 - u) * (1 - u);
    const strength = cue.hs ? 1.28 : 1;
    const billboardQ = this.camera && this.camera.quaternion;

    const coreFade = Math.max(0, 1 - u * 4);
    const coreScale = strength * 0.2 * coreFade * coreFade;
    this._s.setScalar(coreScale);
    this._m4.compose(
      this._v.set(cue.x, cue.y, cue.z), this._q.identity(), this._s,
    );
    this.impactCoreMesh.setMatrixAt(idx, this._m4);
    if (cue.hs) this._col.setRGB(1.7 * coreFade, 2 * coreFade, 2.35 * coreFade);
    else this._col.setRGB(2.2 * coreFade, 1.45 * coreFade, 0.85 * coreFade);
    this.impactCoreMesh.setColorAt(idx, this._col);

    const ringScale = strength * (0.15 + ease * 0.78);
    this._s.setScalar(ringScale);
    this._m4.compose(
      this._v.set(cue.x, cue.y, cue.z),
      billboardQ ? this._q.copy(billboardQ) : this._q.identity(),
      this._s,
    );
    this.impactRingMesh.setMatrixAt(idx, this._m4);
    if (cue.hs) this._col.setRGB(0.22 * fade, 1.35 * fade, 2.1 * fade);
    else this._col.setRGB(1.55 * fade, 0.28 * fade, 0.08 * fade);
    this.impactRingMesh.setColorAt(idx, this._col);

    const crossScale = strength * (0.12 + ease * 0.63);
    this._s.setScalar(crossScale);
    this._e.set(0, 0, cue.rot + u * (cue.hs ? 0.7 : 0.35));
    this._q.setFromEuler(this._e);
    if (billboardQ) this._q.premultiply(billboardQ);
    this._m4.compose(this._v.set(cue.x, cue.y, cue.z), this._q, this._s);
    this.impactCrossMesh.setMatrixAt(idx, this._m4);
    if (cue.hs) this._col.setRGB(0.5 * fade, 1.65 * fade, 2.25 * fade);
    else this._col.setRGB(1.8 * fade, 0.55 * fade, 0.12 * fade);
    this.impactCrossMesh.setColorAt(idx, this._col);
  }

  /** debrisTint of the cell at (x, y, z), so place-skinned maps (Harbor, Conquest) match too. */
  tintAt(blockType, face, x, y, z) {
    const { zone, dimensions } = this;
    return debrisTint(blockType, face, this.remap, zone
      && (tile => zone(tile, Math.floor(x), Math.floor(z), dimensions, face, Math.floor(y))), this.sides);
  }

  _cameraDistSq(x, y, z) {
    const pos = this.camera?.position;
    return pos ? (pos.x - x) ** 2 + (pos.y - y) ** 2 + (pos.z - z) ** 2 : 0;
  }

  wallDust(blockType, hit, point) {
    if (this._disposed || this._cameraDistSq(point[0], point[1], point[2]) > WALL_DUST_RANGE_SQ) return;
    // Lift particles a centimetre out of the surface so the voxel doesn't hide their first frame.
    const x = point[0] + hit.nx * 0.01;
    const y = point[1] + hit.ny * 0.01;
    const z = point[2] + hit.nz * 0.01;
    const tint = this.tintAt(blockType, hit.ny > 0 ? 2 : hit.ny < 0 ? 3 : 0, hit.x, hit.y, hit.z);
    const kind = blockSoundFor(blockType);
    this.breaks.plume(blockType, tint, x, y, z, [hit.nx, hit.ny, hit.nz], .42);
    const outward = [hit.nx * 0.25, hit.ny * 0.25, hit.nz * 0.25];
    const fragment = this.breaks.fragment(blockType);
    const flecks = { ...(kind === 'glass' ? GLASS_PARTICLES : DUST_PARTICLES),
      outward, fragment, gravity: fragment.mat.gravity, stretch: fragment.mat.stretch };
    if (kind === 'metal') {
      // Flash, sparks and a few flecks of the struck paint, so a hit on steel reads at range.
      this.spawnParticles(x, y, z, 7, 0xffd76a, { ...METAL_PARTICLES, outward });
      this.spawnParticles(x, y, z, 1, 0xffe3a8, STRIKE_PARTICLES);
      this.spawnParticles(x, y, z, 3, tint, flecks);
      return;
    }
    this.spawnParticles(x, y, z, 9, tint, flecks);
    if (kind === 'glass') this.spawnParticles(x, y, z, 2, 0xffffff, GLINT_PARTICLES);
  }

  /**
   * One accepted pickaxe contact. Dig hits chip a few block-coloured squares off
   * the struck face; the break fills the whole block volume with a radial burst,
   * like Minecraft's 4x4x4 break shower. Metal and glass add two contact glints.
   */
  mine(ev) {
    if (this._disposed || this.rim?.hides(ev.x, ev.y, ev.z)) return;
    if (this.breaks.shapedMine(ev)) return;
    const material = pickaxeMaterial(ev.from);
    const tint = this.tintAt(ev.from, ev.ny > 0 ? 2 : ev.ny < 0 ? 3 : 0, ev.x, ev.y, ev.z);
    const broken = ev.progress >= 1;
    if (broken && this.breaks.rigid?.available && !this.getBlockFn(ev.x, ev.y, ev.z))
      this.breaks.scatter(ev.x, ev.y, ev.z, ev.from, [ev.nx, ev.ny, ev.nz]);
    // A shaped cell's surface can lie inside the cell.
    const depth = broken ? 0 : this._faceDepth(ev);
    const x = ev.x + 0.5 + ev.nx * (broken ? 0 : 0.53 - depth);
    const z = ev.z + 0.5 + ev.nz * (broken ? 0 : 0.53 - depth);
    let y = ev.y + 0.5 + ev.ny * (broken ? 0 : 0.53 - depth);
    // Digging into smooth ground: the chips come off the surface over the block.
    if (!broken && ev.ny > 0) y = Math.max(y, (this._surfaceOver(x, y, z) ?? y - 0.03) + 0.03);
    const outward = [ev.nx * 0.18, ev.ny * 0.18, ev.nz * 0.18];
    this.breaks.plume(ev.from, tint, x, y, z, [ev.nx, ev.ny, ev.nz], broken ? .86 : .43);
    this.spawnParticles(x, y, z, broken ? MINE_BREAK_PARTICLES : MINE_HIT_PARTICLES, tint, broken
      ? { ...BLOCK_PARTICLES, spread: 0.42, radial: 3.2, speed: 0.6 }
      : { ...BLOCK_PARTICLES, outward, spread: 0.3, flat: [ev.nx, ev.ny, ev.nz] });
    if (material === 'glass' || material === 'metal') {
      const inset = this._faceDepth(ev);
      const gx = ev.x + 0.5 + ev.nx * (0.53 - inset), gy = ev.y + 0.5 + ev.ny * (0.53 - inset);
      const gz = ev.z + 0.5 + ev.nz * (0.53 - inset);
      this.spawnParticles(gx, gy, gz, 2, 0xfff1cf, GLINT_PARTICLES);
    }
  }

  /**
   * IRON PICK player hit by kind: crit and backstab burst pixel stars (pale /
   * crimson), a full armor absorb throws brass sparks, a knockback shove a puff.
   */
  meleeHit(ev, kind) {
    if (this._disposed) return;
    const x = Number(ev?.vx), y = Number(ev?.vy), z = Number(ev?.vz);
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) return;
    if (kind === 'crit') this.spawnStars(x, y, z, CRIT_STARS, CRIT_TINT);
    else if (kind === 'backstab') this.spawnStars(x, y, z, BACKSTAB_STARS, BACKSTAB_TINT);
    else if (kind === 'armor') this.spawnParticles(x, y, z, 6, 0xffd78a, METAL_PARTICLES);
    else if (kind === 'knockback') this.spawnParticles(x, y - 0.5, z, 6, 0xe6e2da, PUFF_PARTICLES);
  }

  spawnStars(x, y, z, count, tint) {
    if (this._disposed) return;
    const col = this._col.setHex(tint);
    for (let i = 0; i < count; i++) {
      let idx = this._starFree;
      while (idx < this.stars.length && this.stars[idx].active) idx++;
      if (idx < this.stars.length) this._starFree = idx + 1;
      else idx = freeOldestIndex(this.stars);
      this._starCount = Math.max(this._starCount, idx + 1);
      const star = this.stars[idx];
      const th = Math.random() * TAU, up = Math.random() * 2 - 1;
      const flat = Math.sqrt(1 - up * up), speed = 3 + Math.random() * 3;
      star.active = true;
      star.t = 0;
      star.life = 0.45 + Math.random() * 0.4;
      star.size = 0.05 + Math.random() * 0.035;
      star.x = x + Math.cos(th) * flat * 0.2;
      star.y = y + up * 0.35;
      star.z = z + Math.sin(th) * flat * 0.2;
      star.vx = Math.cos(th) * flat * speed;
      star.vy = up * speed * 0.8 + 1.4;
      star.vz = Math.sin(th) * flat * speed;
      star.spin = (Math.random() - 0.5) * 6;
      star.rot = Math.random() * TAU;
      const shade = 0.78 + Math.random() * 0.3;
      star.colR = col.r * shade; star.colG = col.g * shade; star.colB = col.b * shade;
      this.starsSpawned++;
    }
    this.starMesh.count = this._starCount;
    this.starMesh.visible = this._starCount > 0;
  }

  /** How far behind the struck face of a shaped cell its first matter lies, along the face centre. */
  _faceDepth(ev) {
    const shape = this.getBlockFn.shapeAt?.(ev.x, ev.y, ev.z);
    if (!shape) return 0;
    const step = 1 / shape.res;
    for (let depth = 0; depth < 1; depth += step) {
      const inward = 0.5 - depth - step / 2;
      if (pointSolid(this._solidAt, ev.x + 0.5 + ev.nx * inward, ev.y + 0.5 + ev.ny * inward,
        ev.z + 0.5 + ev.nz * inward)) return depth;
    }
    return 0;
  }

  setBreakField(field, tier) {
    this.breaks.attach(field, tier);
  }

  addContactShadows(shadows) {
    if (!this._disposed) this.breaks.addContactShadows(shadows);
  }

  chipBlock(ev) {
    if (!this._disposed && !this.rim?.hides(ev.x, ev.y, ev.z)) this.breaks.chip(ev);
  }

  explodeBlock(x, y, z, blockId) {
    if (!this._disposed && !this.rim?.hides(x, y, z)) this.breaks.burst(x, y, z, blockId);
  }

  /**
   * Fragments a burst throws out, in the colour of the ground, wall or ceiling it
   * struck (with a share of charred pieces). Airbursts only shed a few.
   */
  blastDebris(x, y, z) {
    if (this._disposed || ![x, y, z].every(Number.isFinite) || this._cameraDistSq(x, y, z) > BLAST_DEBRIS_RANGE_SQ) return;
    let struck = 0, sx = x, sy = y, sz = z;
    for (let i = 0; i < BLAST_PROBES.length && !isSolidBlock(struck); i++) {
      const [dx, dy, dz] = BLAST_PROBES[i];
      sx = Math.floor(x + dx); sy = Math.floor(y + dy); sz = Math.floor(z + dz);
      struck = this.getBlockFn(sx, sy, sz);
    }
    const solid = isSolidBlock(struck);
    // The underside tile: a blast through grass throws up soil, not turf paint.
    const tint = solid ? this.tintAt(struck, 3, sx, sy, sz) : 0x4a453f;
    const burst = { speed: 6.2, gravity: 17, size: 1.05, life: 1.25, debris: true };
    this.spawnParticles(x, y, z, solid ? 28 : 8, tint, burst);
    this.spawnParticles(x, y, z, solid ? 12 : 4, 0x35302b, { ...burst, speed: 7.5, size: 0.8 });
  }

  spawnParticles(x, y, z, count, tint, opt) {
    if (this._disposed) return;
    const random = opt.random ?? Math.random;
    const col = this._col.setHex(tint);
    for (let i = 0; i < count; i++) {
      const idx = this._partCount < this.parts.length
        ? this._partCount++ : freeOldestIndex(this.parts);
      const p = this.parts[idx];
      p.active = true;
      p.t = 0;
      p.life = opt.life * (0.6 + random() * 0.8);
      p.debris = !!opt.debris;
      p.fragment = opt.fragment || null;
      p.grain = p.fragment ? Math.fround(random()) : 0;
      p.resting = p.landed = false;
      // Broken material is mostly crumbs with a few larger chunks.
      p.size = opt.size * (p.fragment?.large ? .8 + random() * .41 : p.debris ? 0.4 + random() ** 3 * 0.95 : 0.6 + random() * 0.9);
      p.sx = p.debris ? 0.75 + random() * 0.55 : 1;
      p.sy = !p.debris ? 1 : opt.thin ? 0.16 : 0.5 + random() * 0.5;
      p.sz = p.debris ? 0.75 + random() * 0.55 : 1;
      if (opt.stretch) {
        p.sx *= opt.stretch[0];
        p.sy *= opt.stretch[1];
        p.sz *= opt.stretch[2];
      }
      p.spark = !!opt.sparks;
      p.gravity = opt.gravity ?? 20;
      p.softness = !!opt.softness;
      p.glint = !!opt.spriteGlint;
      p.blocky = !!opt.blocky;
      p.self = Math.fround(opt.self ?? DEBRIS_SELF);
      this._setLook(idx, p);
      p.x = x;
      p.y = y;
      p.z = z;
      // Volume spread: jitter the start inside a box (flattened onto a struck face).
      let ox = 0, oy = 0, oz = 0;
      if (opt.spread) {
        ox = (random() * 2 - 1) * opt.spread;
        oy = (random() * 2 - 1) * opt.spread;
        oz = (random() * 2 - 1) * opt.spread;
        if (opt.flat) { ox *= 1 - Math.abs(opt.flat[0]); oy *= 1 - Math.abs(opt.flat[1]); oz *= 1 - Math.abs(opt.flat[2]); }
        p.x += ox; p.y += oy; p.z += oz;
      }
      const th = random() * TAU;
      const ph = random() * Math.PI;
      const speed = opt.speed * (
        opt.sparks ? 0.6 + random() : 0.35 + random() * 0.85
      );
      p.vx = Math.sin(ph) * Math.cos(th) * speed;
      p.vy = Math.abs(Math.cos(ph)) * speed * (opt.sparks ? 1 : 0.9);
      p.vz = Math.sin(ph) * Math.sin(th) * speed;
      if (opt.outward) {
        p.vx += opt.outward[0] * 7;
        p.vy += opt.outward[1] * 4 + 1.2;
        p.vz += opt.outward[2] * 7;
      }
      if (opt.radial) {
        p.vx += ox * opt.radial;
        p.vy += oy * opt.radial + 1.2;
        p.vz += oz * opt.radial;
      }
      if (opt.velocity) {
        p.vx += opt.velocity[0];
        p.vy += opt.velocity[1];
        p.vz += opt.velocity[2];
      }
      p.spinX = p.blocky ? 0 : (random() - 0.5) * 12;
      p.spinY = p.blocky ? 0 : (random() - 0.5) * 12;
      p.rx = p.blocky ? 0 : random() * TAU;
      p.ry = p.blocky ? 0 : random() * TAU;
      p.rz = p.blocky ? 0 : random() * TAU;
      // One brightness per chip: separate channel noise turned grey stone lilac and mint.
      // Broken faces are a little lighter than the weathered surface, so hits still read.
      const shade = p.blocky ? 0.68 + random() * 0.42 : p.debris ? 0.85 + random() * 0.5 : 0.75 + random() * 0.4;
      p.colR = col.r * shade;
      p.colG = col.g * shade;
      p.colB = col.b * shade;
      this.particlesSpawned++;
    }
    this.partMesh.count = this._partCount;
    this.partMesh.visible = this._partCount > 0;
  }

  update(dt) {
    if (this._disposed) return;
    this.breaks.update(dt);
    let impactsDirty = false;
    let impactDrawCount = 0;
    for (let i = 0; this._impactCount && i < this.impactCoreMesh.count; i++) {
      const cue = this.impacts[i];
      if (!cue.active) continue;
      impactsDirty = true;
      cue.t += dt;
      if (cue.t >= cue.life) {
        cue.active = false;
        this._impactCount--;
        for (const mesh of this.impactMeshes) hideInstance(mesh, i);
        continue;
      }
      this._updateImpactCue(i, cue, cue.t / cue.life);
      impactDrawCount = i + 1;
    }
    if (impactsDirty) for (const mesh of this.impactMeshes) {
      mesh.count = impactDrawCount;
      mesh.visible = impactDrawCount > 0;
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }

    let particlesDirty = false;
    const chipDrag = Math.pow(0.667, dt); // Minecraft's 0.98 per tick
    const sparkDrag = Math.exp(-1.8 * dt);
    let partCount = 0;
    let sparkCount = 0;
    for (let read = 0; read < this._partCount; read++) {
      const p = this.parts[read];
      particlesDirty = true;
      p.t += dt;
      if (p.t >= p.life) {
        p.active = false;
        p.fragment = null;
        continue;
      }
      // Pack survivors in their original order, moving only already expired
      // records back into the free suffix. Each live record advances once.
      const i = partCount++;
      if (i !== read) {
        this.parts[read] = this.parts[i];
        this.parts[i] = p;
        this._setLook(i, p);
      }
      if (p.glint) {
        const k = p.t / p.life, glow = 2.4 * (1 - k);
        this._hideChip(i, p);
        this._s.setScalar(0.03 * p.size * (0.6 + k));
        this._m4.compose(this._v.set(p.x, p.y, p.z), this._q.identity(), this._s);
        this.sparkMesh.setMatrixAt(sparkCount, this._m4);
        this.sparkMesh.setColorAt(sparkCount++, this._col.setRGB(p.colR * glow, p.colG * glow, p.colB * glow));
        continue;
      }
      if (p.fragment) this.breaks.advance(p, dt);
      else this._moveParticle(p, dt, chipDrag, sparkDrag);
      if (p.spark) {
        this._hideChip(i, p);
        this._writeSpark(sparkCount++, p);
        continue;
      }
      p.rx += p.spinX * dt;
      p.ry += p.spinY * dt;
      const left = 1 - p.t / p.life;
      // Solid chips keep their colour: blocky ones pop out over their last 60 ms,
      // fragments shrink away at the end, soft droplets shrink all along.
      const scale = p.size * (p.blocky ? Math.min(1, (p.life - p.t) / 0.06)
        : p.softness ? left * left : p.debris ? Math.min(1, left * 4) : 0.4 + left * 0.6);
      this._e.set(p.rx, p.ry, p.rz);
      this._q.setFromEuler(this._e);
      this._s.set(scale * p.sx, scale * p.sy, scale * p.sz);
      // The base stays in contact during the last moments of a resting chip.
      const y = p.resting ? p.y - (p.size - scale) * p.sy * CHIP_HALF : p.y;
      this._m4.compose(this._v.set(p.x, y, p.z), this._q, this._s);
      this.partMesh.setMatrixAt(i, this._m4);
      this.partMesh.setColorAt(i, this._col.setRGB(p.colR, p.colG, p.colB));
    }
    if (particlesDirty) {
      for (let i = partCount; i < this._partCount; i++) hideInstance(this.partMesh, i);
      this._partCount = partCount;
      this.partMesh.count = this._partCount;
      this.partMesh.visible = this._partCount > 0;
      this.partMesh.instanceMatrix.needsUpdate = true;
      if (this.partMesh.instanceColor) this.partMesh.instanceColor.needsUpdate = true;
      this.sparkMesh.count = sparkCount;
      this.sparkMesh.visible = sparkCount > 0;
      if (sparkCount) {
        this.sparkMesh.instanceMatrix.needsUpdate = true;
        this.sparkMesh.instanceColor.needsUpdate = true;
      }
    }
    this._updateStars(dt);
  }

  _moveParticle(p, dt, chipDrag, sparkDrag) {
    const wasVy = p.vy;
    p.vy -= p.gravity * dt;
    if (p.blocky) {
      p.vx *= chipDrag; p.vy *= chipDrag; p.vz *= chipDrag;
    } else if (p.spark) {
      p.vx *= sparkDrag; p.vy *= sparkDrag; p.vz *= sparkDrag;
    }
    const prevX = p.x, prevY = p.y, prevZ = p.z;
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.z += p.vz * dt;
    if (p.blocky || p.debris) {
      const half = p.blocky ? 0.04 : p.size * p.sy * CHIP_HALF * 0.8;
      const bottom = p.y - half;
      // The surface under the chip: the cell top, or a curb or tread inside it.
      const ground = p.vy < 0 ? this._surfaceOver(p.x, bottom, p.z) : null;
      const top = ground ?? (p.vy < 0 && pointSolid(this._solidAt, p.x, bottom, p.z)
        ? surfaceAbove(this.getBlockFn.shapeAt, p.x, bottom, p.z) : NaN);
      // A chip skimming up a slope counts as landing on it.
      if (prevY >= top - (ground === null ? 0 : 0.3)) {
        // Chips that came down through a top face rest there and slide to a stop.
        // Hard-landing fragments hop once or twice first, then lie still.
        p.y = top + half;
        p.vy = p.debris && p.vy < -2.5 ? p.vy * -0.28 : 0;
        p.vx *= 0.7;
        p.vz *= 0.7;
        if (p.debris && !p.vy) { p.spinX = 0; p.spinY = 0; p.rx = 0; p.rz = 0; }
      } else if (this._solidParticleAt(p.x, p.y, p.z)) {
        // Entered a wall or ceiling from the side or below: never lift it onto
        // that block's top. Side hits lose their drift; ceiling hits stop rising.
        p.x = prevX; p.z = prevZ; p.vx = 0; p.vz = 0;
        if (this._solidParticleAt(p.x, p.y, p.z)) { p.y = prevY; if (p.vy > 0) p.vy = 0; }
        if (this._solidParticleAt(p.x, p.y, p.z)) p.t = p.life;
      }
    } else if (p.vy < 0 && wasVy < 0) {
      if (solidPoint(this._solidAt, p.x, p.y - 0.04, p.z)) {
        p.y += 0.05;
        p.vy *= -0.35;
        p.vx *= 0.6;
        p.vz *= 0.6;
      }
    }
  }

  _setLook(i, p) {
    const look = this.partShade.array, blocky = p.blocky ? 1 : 0, surface = p.fragment?.mat.surface || 0;
    const j = i * 4;
    if (look[j] === blocky && look[j + 1] === p.self && look[j + 2] === surface && look[j + 3] === p.grain) return;
    this.partShade.setXYZW(i, blocky, p.self, surface, p.grain);
    this.partShade.needsUpdate = true;
  }

  /** A glowing record draws in the spark batch; its chip slot collapses in place. */
  _hideChip(i, p) {
    this._m4.compose(this._v.set(p.x, p.y, p.z), this._q.identity(), this._s.setScalar(0));
    this.partMesh.setMatrixAt(i, this._m4);
    this.partMesh.setColorAt(i, this._col.setRGB(p.colR, p.colG, p.colB));
  }

  /** A thin streak along the velocity, white-hot at birth and cooling towards red. */
  _writeSpark(slot, p) {
    const k = p.t / p.life, left = 1 - k;
    const speed = Math.hypot(p.vx, p.vy, p.vz);
    const length = Math.max(0.02, Math.min(0.4, speed * 0.032)) * (1 - k * 0.5);
    const eye = this.camera?.position;
    const far = eye ? Math.hypot(p.x - eye.x, p.y - eye.y, p.z - eye.z) * SPARK_MIN_WIDTH : 0;
    const width = Math.max(0.012 * p.size, far) * (1 - k * 0.5);
    if (speed > 1e-3) this._dir.set(p.vx / speed, p.vy / speed, p.vz / speed);
    else this._dir.set(0, 1, 0);
    this._q.setFromUnitVectors(this._forward, this._dir);
    this._v.set(p.x, p.y, p.z).addScaledVector(this._dir, -length * 0.4);
    this._s.set(width, width, length);
    this._m4.compose(this._v, this._q, this._s);
    this.sparkMesh.setMatrixAt(slot, this._m4);
    // HDR for the bloom pass. Only warm sparks redden; energy sparks keep their hue.
    const heat = 0.4 * left + 2.4 * left * left;
    const warm = Math.max(0, Math.min(1, (p.colR - p.colB) * 2));
    const core = Math.max(0, 1 - k * 4) * 0.7;
    this.sparkMesh.setColorAt(slot, this._col.setRGB(
      p.colR * heat + core,
      p.colG * heat * (1 - warm * 0.6 * k) + core,
      p.colB * heat * (1 - warm * 0.85 * k) + core,
    ));
  }

  _updateStars(dt) {
    let dirty = false;
    const billboardQ = this.camera && this.camera.quaternion;
    const brake = Math.exp(-5.5 * dt);
    let starCount = 0;
    // Fixed slots retain transparent draw order when a later spawn fills a
    // hole before a surviving star. Only the unused tail leaves the draw range.
    for (let i = 0; i < this._starCount; i++) {
      const star = this.stars[i];
      if (!star.active) continue;
      dirty = true;
      star.t += dt;
      if (star.t >= star.life) {
        star.active = false;
        this._starFree = Math.min(this._starFree, i);
        hideInstance(this.starMesh, i);
        continue;
      }
      starCount = i + 1;
      star.vx *= brake; star.vz *= brake;
      star.vy = star.vy * brake - 2.5 * dt;
      star.x += star.vx * dt; star.y += star.vy * dt; star.z += star.vz * dt;
      star.rot += star.spin * dt;
      const k = star.t / star.life;
      this._e.set(0, 0, star.rot);
      this._q.setFromEuler(this._e);
      if (billboardQ) this._q.premultiply(billboardQ);
      this._s.setScalar(star.size * (1 - k * k));
      this._m4.compose(this._v.set(star.x, star.y, star.z), this._q, this._s);
      this.starMesh.setMatrixAt(i, this._m4);
      this.starMesh.setColorAt(i, this._col.setRGB(star.colR, star.colG, star.colB));
    }
    if (dirty) {
      this._starCount = starCount;
      this._starFree = Math.min(this._starFree, starCount);
      this.starMesh.count = this._starCount;
      this.starMesh.visible = this._starCount > 0;
      this.starMesh.instanceMatrix.needsUpdate = true;
      if (this.starMesh.instanceColor) this.starMesh.instanceColor.needsUpdate = true;
    }
  }

  _solidParticleAt(x, y, z) {
    return solidPoint(this._solidAt, x, y, z);
  }

  /** The smooth surface (ground-field.js) over a point just below it, else null. */
  _surfaceOver(x, y, z) {
    const surface = this._solidAt.groundField?.()?.surfaceY(x, z) ?? null;
    return surface !== null && y < surface && y > surface - 1.5 ? surface : null;
  }

  dispose() {
    if (this._disposed) return;
    this._disposed = true;
    this.breaks.dispose();
    for (const mesh of [this.partMesh, this.sparkMesh, this.starMesh, ...this.impactMeshes]) {
      this.scene.remove(mesh);
      mesh.dispose();
      mesh.geometry.dispose();
      mesh.material.dispose();
    }
  }
}
