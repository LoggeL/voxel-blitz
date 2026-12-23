// Grass tufts: short crossed blades on exposed grass tops. Purely visual and
// deliberately tiny (<= 0.22 m), so a tuft can never read as cover or hide a
// player's feet. Placement is a pure hash of the block position, identical on
// every client and every rebuild. The world is split into 64 x 64 regions with
// one merged mesh each (a 192 x 144 map needs at most 9 draws). Every grass
// cell owns a fixed vertex slot in its region, so a block delta that hides or
// reveals a tuft rewrites that slot in place; only newly placed grass relays
// out a region, at most one region per frame.
//
// Large worlds stream instead (`streaming: true`): one region per completed
// 16 x 16 detail chunk within STREAM_RADIUS chunks of the view, built when the
// chunk mesh lands (nearest first, two per frame) and released when the chunk
// is evicted or falls out of reach, so tufts never cost a full-map scan, only
// grow where detailed terrain is drawn and stay within (2r+1)^2 draws. A blade
// is 0.22 m: past ~55 m it is below a pixel, so farther regions are wasted.

import * as THREE from '../vendor/three.module.js';
import { AIR, GRASS, MC_GRASS } from '../../../shared/world/blocks.js';
import * as WORLD_BLOCKS from '../../../shared/world/blocks.js';
import { patchVoxelLitMaterial, createVoxelLightUniforms } from './voxel-light.js';
import { displaySettings } from '../ui/display-settings.js';
import { materialColor } from './distant-voxel-shell.js';

export const TUFT_REGION = 64;
export const TUFT_MAX_HEIGHT = 0.22;
/** Blades per tuft; each blade is one triangle emitted with both windings. */
const BLADES = 5;
/** Average tufts per exposed grass top at density 1. */
const TUFTS_PER_BLOCK = 1.5;
/** Tip sway in metres at full motion. */
const SWAY_AMPLITUDE = 0.035;

/** Detail chunk edge for streamed regions (chunks.js CHUNK_X). */
const STREAM_REGION = 16;
/** Streamed regions built per frame. */
const STREAM_BUILDS_PER_FRAME = 2;
/** Chebyshev reach (in detail chunks) of streamed tufts around the view chunk. */
export const TUFT_STREAM_RADIUS = 3;
/** Horizontal distance (m) over which streamed tufts shrink cleanly into the ground. */
export const TUFT_FADE_START = 34;
export const TUFT_FADE_END = 47.5;

// Frontier's meadow, dry grass and wheat (WP4 blocks) once those ids exist.
const LARGE_WORLD_GRASS = [WORLD_BLOCKS.MEADOW, WORLD_BLOCKS.DRY_GRASS, WORLD_BLOCKS.FIELD_WHEAT,
  WORLD_BLOCKS.BAILEY_TURF, WORLD_BLOCKS.BAILEY_STRAW].filter(Number.isInteger);
const GRASS_BLOCKS = new Set([GRASS, MC_GRASS, ...LARGE_WORLD_GRASS]);

// Linear base tones taken from each grass top tile's average colour: the
// blade roots melt into the tile, the tips catch a little more light.
const TONES = new Map([
  [GRASS, new THREE.Color().setRGB(83 / 255, 128 / 255, 51 / 255, THREE.SRGBColorSpace)], // atlas grassTop base
  [MC_GRASS, new THREE.Color().setRGB(104 / 255, 158 / 255, 66 / 255, THREE.SRGBColorSpace)],
]);
for (const id of LARGE_WORLD_GRASS) {
  // The painter average is already linear; blades sit a little above the tile.
  const [r, g, b] = materialColor(id, 2);
  TONES.set(id, new THREE.Color(r / 255 * 1.05, g / 255 * 1.05, b / 255 * 1.05));
}
const ROOT_SHADE = 0.55;
/** Sunlit, slightly yellowed tips (r, g, b gain over the base tone). */
const TIP_GAIN = [1.5, 1.34, 1.05];
/** Ironfjord frosted Nordic tundra & alpine heather blade tones (matching MAP_SURFACES.fjord). */
const FJORD_TONES = new Map([
  [GRASS, new THREE.Color().setRGB(102 / 255, 122 / 255, 102 / 255, THREE.SRGBColorSpace)],
  [MC_GRASS, new THREE.Color().setRGB(102 / 255, 122 / 255, 102 / 255, THREE.SRGBColorSpace)],
  ...(Number.isInteger(WORLD_BLOCKS.MEADOW) ? [[WORLD_BLOCKS.MEADOW, new THREE.Color().setRGB(102 / 255, 122 / 255, 102 / 255, THREE.SRGBColorSpace)]] : []),
  ...(Number.isInteger(WORLD_BLOCKS.DRY_GRASS) ? [[WORLD_BLOCKS.DRY_GRASS, new THREE.Color().setRGB(148 / 255, 142 / 255, 124 / 255, THREE.SRGBColorSpace)]] : []),
  ...(Number.isInteger(WORLD_BLOCKS.FIELD_WHEAT) ? [[WORLD_BLOCKS.FIELD_WHEAT, new THREE.Color().setRGB(154 / 255, 148 / 255, 132 / 255, THREE.SRGBColorSpace)]] : []),
]);
/** Subtle cool rime-frosted blade tips on Ironfjord instead of warm summer yellow. */
const FJORD_TIP_GAIN = [1.28, 1.35, 1.42];
const FJORD_STYLES = new Map([...FJORD_TONES].map(([id, tone]) => [id, Object.freeze({
  tone,
  rootShade: ROOT_SHADE,
  tipGain: FJORD_TIP_GAIN,
  heightMin: 0.55, heightSpan: 0.45,
  widthMin: 0.032, widthSpan: 0.02,
  leanMin: 0.25, leanSpan: 0.3,
})]));

// Arid Redrock desert-scrub variants (dusty grey-green sagebrush and sun-bleached
// straw bunchgrass), strictly <= TUFT_MAX_HEIGHT so they never read as cover.
const ARID_STYLES = Object.freeze({
  sage: Object.freeze({
    tone: new THREE.Color().setRGB(106 / 255, 116 / 255, 80 / 255, THREE.SRGBColorSpace),
    rootShade: 0.58,
    tipGain: [1.34, 1.32, 1.18],
    heightMin: 0.48, heightSpan: 0.44,
    widthMin: 0.044, widthSpan: 0.024,
    leanMin: 0.45, leanSpan: 0.40,
  }),
  scrub: Object.freeze({
    tone: new THREE.Color().setRGB(174 / 255, 134 / 255, 84 / 255, THREE.SRGBColorSpace),
    rootShade: 0.56,
    tipGain: [1.34, 1.24, 1.06],
    heightMin: 0.44, heightSpan: 0.44,
    widthMin: 0.026, widthSpan: 0.018,
    leanMin: 0.30, leanSpan: 0.32,
  }),
});

function hash(x, y, z, salt) {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 2147483647) ^ Math.imul(salt, 144665);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

const TUFT_VERTEX_PARS = /* glsl */ `
attribute float tuftSway;
uniform float tuftTime;
uniform float tuftAmplitude;
uniform float tuftFadeStart;
uniform float tuftFadeEnd;
uniform vec4 tuftBlast;
`;

// Normals point straight up so blades shade exactly like the grass top they
// grow from; the tip sways by world position, the root stays planted.
const TUFT_BEGIN_NORMAL = /* glsl */ `
vec3 objectNormal = vec3( 0.0, 1.0, 0.0 );
`;

const TUFT_BEGIN_VERTEX = /* glsl */ `
#include <begin_vertex>
{
  float tuftScale = 1.0;
  if ( tuftFadeEnd > 0.0 ) {
    float tuftDist = length( position.xz - cameraPosition.xz );
    tuftScale = 1.0 - smoothstep( tuftFadeStart, tuftFadeEnd, tuftDist );
  }
  float tuftTip = tuftSway / ${TUFT_MAX_HEIGHT.toFixed(4)};
  float tuftPhase = dot( position.xz, vec2( 0.61, 0.37 ) ) + tuftTime * 1.9;
  float gust = 0.65 + 0.35 * sin( tuftTime * 0.43 + position.x * 0.05 );
  transformed.xz += tuftTip * tuftAmplitude * tuftScale * gust
    * vec2( sin( tuftPhase ) + 0.6, 0.55 * cos( tuftPhase * 0.83 ) );
  // A pressure wave (centre x, z, front radius, strength): blades lie flat behind the front and rise again.
  vec2 blastOut = position.xz - tuftBlast.xy;
  float blastGap = tuftBlast.z - length( blastOut );
  float blastPush = tuftBlast.w * tuftTip * tuftScale * smoothstep( 0.0, 1.5, blastGap ) * exp( - max( blastGap, 0.0 ) * 0.075 );
  transformed.xz += normalize( blastOut + vec2( 0.0001 ) ) * blastPush * 0.2;
  transformed.y -= tuftSway * blastPush * 0.75;
  // Shrink blade height smoothly to 0 and tuck collapsed blades 6 mm below the
  // surface ahead of the 48 m stream edge so chunks stream with zero pop-in.
  transformed.y -= tuftSway * ( 1.0 - tuftScale ) + 0.006 * ( 1.0 - tuftScale );
}
`;

/** Lambert, vertex coloured, voxel lit, with the sway & distance-fade patch. One program per map. */
export function createTuftMaterial(lightUniforms = createVoxelLightUniforms(), { fadeStart = 0, fadeEnd = 0 } = {}) {
  const material = new THREE.MeshLambertMaterial({ vertexColors: true });
  material.name = 'grass-tufts';
  const uniforms = {
    tuftTime: { value: 0 },
    tuftAmplitude: { value: SWAY_AMPLITUDE },
    tuftFadeStart: { value: fadeStart },
    tuftFadeEnd: { value: fadeEnd },
    tuftBlast: { value: new THREE.Vector4( 0, 0, 0, 0 ) },
  };
  material.userData.tuftUniforms = uniforms;
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${TUFT_VERTEX_PARS}`)
      .replace('#include <beginnormal_vertex>', TUFT_BEGIN_NORMAL)
      .replace('#include <begin_vertex>', TUFT_BEGIN_VERTEX);
  };
  material.customProgramCacheKey = () => 'grass-tufts';
  return patchVoxelLitMaterial(material, lightUniforms, 'voxel-lit');
}

const VERTS_PER_TUFT = BLADES * 3;

/** Tufts a grass top carries at this density (pure hash, fixed per cell). */
function tuftCount(x, y, z, perBlock) {
  const whole = Math.floor(perBlock);
  return whole + (hash(x, y, z, 5) < perBlock - whole ? 1 : 0);
}

/**
 * Write one tuft's blades for the grass top at block (x, y, z) into the
 * region arrays at vertex offset `v`. Colour and sway always, positions only
 * when `pos` is given. On smooth ground (`ground`, the field whose column top
 * is this block) every blade roots on the surface.
 */
function writeTuft(pos, col, sway, v, x, y, z, k, tone, ground = null, style = null) {
  const cx = x + 0.14 + hash(x, y, z, 11 + k) * 0.72;
  const cz = z + 0.14 + hash(x, y, z, 23 + k) * 0.72;
  const top = y + 1.002;
  const hMin = style ? style.heightMin : 0.55, hSpan = style ? style.heightSpan : 0.45;
  const wMin = style ? style.widthMin : 0.032, wSpan = style ? style.widthSpan : 0.02;
  const lMin = style ? style.leanMin : 0.25, lSpan = style ? style.leanSpan : 0.3;
  const height = TUFT_MAX_HEIGHT * (hMin + hSpan * hash(x, y, z, 37 + k));
  const hue = 0.9 + hash(x, y, z, 41 + k) * 0.2;
  const spin = hash(x, y, z, 53 + k) * Math.PI * 2;
  const baseTone = style ? style.tone : tone;
  const rootShade = style ? style.rootShade : ROOT_SHADE;
  const tipGain = style ? style.tipGain : TIP_GAIN;
  const r = baseTone.r * hue, g = baseTone.g, bl = baseTone.b * hue;
  for (let b = 0; b < BLADES; b++, v += 3) {
    const bladeHeight = height * (0.62 + 0.38 * hash(x, y + b, z, 67 + k));
    if (pos) {
      const angle = spin + (b / BLADES) * Math.PI * 2 + (hash(x, y + b, z, 61 + k) - 0.5) * 0.9;
      const dx = Math.cos(angle), dz = Math.sin(angle);
      const width = wMin + wSpan * hash(x, y + b, z, 71 + k);
      const lean = bladeHeight * (lMin + lSpan * hash(x, y + b, z, 73 + k));
      const bx = cx + dx * 0.04, bz = cz + dz * 0.04;
      const root = ground ? ground.surfaceY(bx, bz) + 0.002 : top;
      // Root pair across the blade, tip leaning outwards.
      const o = v * 3;
      pos[o] = bx - dz * width; pos[o + 1] = root; pos[o + 2] = bz + dx * width;
      pos[o + 3] = bx + dz * width; pos[o + 4] = root; pos[o + 5] = bz - dx * width;
      pos[o + 6] = bx + dx * lean; pos[o + 7] = root + bladeHeight; pos[o + 8] = bz + dz * lean;
    }
    if (col) {
      const o = v * 3;
      col[o] = col[o + 3] = r * rootShade;
      col[o + 1] = col[o + 4] = g * rootShade;
      col[o + 2] = col[o + 5] = bl * rootShade;
      col[o + 6] = r * tipGain[0]; col[o + 7] = g * tipGain[1]; col[o + 8] = bl * tipGain[2];
      // Tip stores its exact bladeHeight for distance height-fade & proportional sway.
      sway[v] = 0; sway[v + 1] = 0; sway[v + 2] = bladeHeight;
    }
  }
}

export class GrassTufts {
  /**
   * @param {THREE.Scene|THREE.Object3D} parent
   * @param {Function} getBlock live visual block getter
   * @param {Function} getBlockDamage live visual damage getter (0..1)
   * @param {{sx:number,sy:number,sz:number}} dimensions
   * @param {{density?:number, lightUniforms?:object, receiveShadow?:boolean, mapId?:string|null}} options
   *   density is the graphics tier's grassDensity (0 disables tufts entirely).
   */
  constructor(parent, getBlock, getBlockDamage, dimensions, {
    density = 0, lightUniforms, receiveShadow = false, streaming = false, mapId = null,
  } = {}) {
    this.parent = parent;
    this.getBlock = getBlock;
    this.getBlockDamage = getBlockDamage || (() => 0);
    this.dimensions = dimensions;
    this.mapId = mapId || getBlock?.groundField?.()?.template?.mapId || null;
    this.density = Math.max(0, Math.min(1, Number(density) || 0));
    this.enabled = this.density > 0;
    this.perBlock = TUFTS_PER_BLOCK * this.density;
    this.receiveShadow = receiveShadow;
    this.streaming = streaming === true;
    this.width = Math.ceil(dimensions.sx / TUFT_REGION);
    this.depth = Math.ceil(dimensions.sz / TUFT_REGION);
    this.regions = [];
    this.streamed = new Map();     // detail chunk key -> region (streaming)
    this.seen = { membership: -1, cx: NaN, cz: NaN };
    this.dirty = [];
    this.time = 0;
    this.group = new THREE.Group();
    this.group.name = 'grass-tufts';
    // Stays at the origin: no per-frame matrix work for it and its regions.
    this.group.matrixAutoUpdate = false;
    this.material = this.enabled ? createTuftMaterial(lightUniforms, {
      fadeStart: this.streaming ? TUFT_FADE_START : 0,
      fadeEnd: this.streaming ? TUFT_FADE_END : 0,
    }) : null;
    this.uniforms = this.material?.userData.tuftUniforms || null;
    // Streamed regions appear as the player moves; a zero-draw mesh with the
    // same attributes keeps the tuft program in the scene from the start, so
    // shader warm-up links it before the first region ever exists.
    this.warmMesh = this.enabled && this.streaming ? this.createWarmMesh() : null;
    parent.add(this.group);
  }

  createWarmMesh() {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(9), 3));
    geometry.setAttribute('color', new THREE.BufferAttribute(new Float32Array(9), 3));
    geometry.setAttribute('tuftSway', new THREE.BufferAttribute(new Float32Array(3), 1));
    geometry.setIndex(new THREE.BufferAttribute(new Uint32Array([0, 1, 2]), 1));
    geometry.setDrawRange(0, 0);
    geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(), Infinity);
    const mesh = new THREE.Mesh(geometry, this.material);
    mesh.name = 'grass-tufts-warmup';
    mesh.matrixAutoUpdate = false;
    mesh.frustumCulled = false;
    mesh.receiveShadow = this.receiveShadow;
    mesh.userData.noShadow = true;
    this.group.add(mesh);
    return mesh;
  }

  cellIndex(x, y, z) {
    return (y * this.dimensions.sz + z) * this.dimensions.sx + x;
  }

  /** The smooth ground to root on when block (x, y, z) tops a smooth column. */
  groundAt(x, y, z) {
    const field = this.getBlock.groundField?.();
    return field && field.topY(x, z) === y ? field : null;
  }

  regionOf(x, z) {
    if (this.streaming) return this.streamed.get(`${(x / STREAM_REGION) | 0},${(z / STREAM_REGION) | 0}`);
    return this.regions[((z / TUFT_REGION) | 0) * this.width + ((x / TUFT_REGION) | 0)];
  }

  /** Blocks that may carry grass or (on Redrock) desert-scrub tufts. */
  isTuftBlock(id) {
    return GRASS_BLOCKS.has(id) || (this.mapId === 'redrock' && id === WORLD_BLOCKS.SAND);
  }

  /** Number of tufts for one cell (clumped arid scatter on Redrock desert sand). */
  tuftCountFor(x, y, z, id) {
    if (this.mapId === 'redrock' && id === WORLD_BLOCKS.SAND) {
      const patch = hash(x >> 2, 0, z >> 2, 91);
      const chance = (patch > 0.35 ? 0.36 : 0.08) * this.density;
      if (hash(x, y, z, 97) >= chance) return 0;
      return hash(x, y, z, 103) < 0.32 ? 2 : 1;
    }
    return tuftCount(x, y, z, this.perBlock);
  }

  /** Map-specific style override (Redrock arid sage/scrub, Ironfjord frosted tundra), or null. */
  tuftStyleFor(x, y, z, id, k) {
    if (this.mapId === 'redrock') {
      if (id === WORLD_BLOCKS.SAND) {
        return hash(x, y, z, 109 + k) < 0.56 ? ARID_STYLES.sage : ARID_STYLES.scrub;
      }
      if (id === WORLD_BLOCKS.DRY_GRASS) {
        return hash(x, y, z, 109 + k) < 0.45 ? ARID_STYLES.sage : ARID_STYLES.scrub;
      }
    }
    if (this.isFjord()) return FJORD_STYLES.get(id) ?? null;
    return null;
  }

  /** Grass/scrub top that may carry tufts right now: open air above, no damage, a whole block. */
  exposed(x, y, z) {
    return this.isTuftBlock(this.getBlock(x, y, z))
      && y + 1 < this.dimensions.sy && this.getBlock(x, y + 1, z) === AIR
      && !(this.getBlockDamage(x, y, z) > 0)
      && !this.getBlock.shapeAt?.(x, y, z);
  }

  /** Scan the world once for grass blocks, then lay out every region. */
  build() {
    // Streaming worlds grow tufts per detail chunk instead (syncChunks).
    if (!this.enabled || this.streaming) return this;
    const { sx: SX, sy: SY, sz: SZ } = this.dimensions;
    this.regions = [];
    for (let i = 0; i < this.width * this.depth; i++) {
      this.regions.push({ index: i, cells: new Set(), slots: new Map(), tufts: new Set(), mesh: null, queued: false });
    }
    for (let z = 0; z < SZ; z++) {
      for (let x = 0; x < SX; x++) {
        const region = this.regionOf(x, z);
        for (let y = 0; y < SY; y++) {
          if (this.isTuftBlock(this.getBlock(x, y, z))) region.cells.add(this.cellIndex(x, y, z));
        }
      }
    }
    for (const region of this.regions) this.rebuildRegion(region);
    return this;
  }

  /**
   * Feed one block delta. Every grass cell of a region owns a fixed vertex
   * slot, so a tuft appearing or vanishing (block placed on top, blasted off,
   * damaged) rewrites only its own ~15 vertices in place. Only brand-new grass
   * cells, which have no slot yet, queue a relayout of the region.
   */
  applyBlockDelta(x, y, z, v) {
    if (!this.enabled || (!this.streaming && this.regions.length === 0)) return;
    const { sx: SX, sy: SY, sz: SZ } = this.dimensions;
    if (x < 0 || z < 0 || x >= SX || z >= SZ || y < 0 || y >= SY) return;
    const region = this.regionOf(x, z);
    if (!region) return;
    if (this.isTuftBlock(v)) region.cells.add(this.cellIndex(x, y, z));
    for (let yy = y; yy >= y - 1 && yy >= 0; yy--) {
      const index = this.cellIndex(x, yy, z);
      if (!region.cells.has(index)) continue;
      const show = this.exposed(x, yy, z);
      if (region.tufts.has(index) !== show) this.setShown(region, index, x, yy, z, show);
    }
  }

  isFjord() {
    return (this.mapId || this.getBlock?.groundField?.()?.template?.mapId) === 'fjord';
  }

  toneOf(id) {
    return (this.isFjord() ? FJORD_TONES.get(id) : null) || TONES.get(id);
  }

  /** Show or collapse one cell's tufts inside its region mesh. */
  setShown(region, index, x, y, z, show) {
    const slot = region.slots.get(index);
    if (slot === undefined || !region.mesh) {
      // No slot: an empty-hash cell stays bare; a new grass cell needs a relayout.
      if (show && this.tuftCountFor(x, y, z, this.getBlock(x, y, z)) > 0) this.queue(region);
      return;
    }
    const geometry = region.mesh.geometry;
    const position = geometry.attributes.position;
    const swayAttr = geometry.attributes.tuftSway;
    const count = slot.count * VERTS_PER_TUFT;
    if (show) {
      const id = this.getBlock(x, y, z);
      const color = geometry.attributes.color;
      for (let k = 0; k < slot.count; k++) {
        writeTuft(position.array, color.array, swayAttr.array,
          slot.start + k * VERTS_PER_TUFT, x, y, z, k, this.toneOf(id), this.groundAt(x, y, z),
          this.tuftStyleFor(x, y, z, id, k));
      }
      color.addUpdateRange(slot.start * 3, count * 3);
      color.needsUpdate = true;
      region.tufts.add(index);
    } else {
      // Zero-area triangles: every vertex of the slot collapses onto one point.
      position.array.fill(0, slot.start * 3, (slot.start + count) * 3);
      swayAttr.array.fill(0, slot.start, slot.start + count);
      region.tufts.delete(index);
    }
    swayAttr.addUpdateRange(slot.start, count);
    swayAttr.needsUpdate = true;
    position.addUpdateRange(slot.start * 3, count * 3);
    position.needsUpdate = true;
    region.mesh.visible = region.tufts.size > 0;
  }

  queue(region) {
    if (region.queued) return;
    region.queued = true;
    this.dirty.push(region);
  }

  /**
   * Lay out a region: one vertex slot per grass cell that carries tufts,
   * covered or damaged cells written collapsed so they can appear in place.
   */
  rebuildRegion(region) {
    region.queued = false;
    if (region.mesh) {
      this.group.remove(region.mesh);
      region.mesh.geometry.dispose();
      region.mesh = null;
    }
    region.tufts.clear();
    region.slots.clear();
    const { sx: SX, sz: SZ } = this.dimensions;
    let verts = 0;
    for (const index of region.cells) {
      const x = index % SX;
      const z = ((index / SX) | 0) % SZ;
      const y = (index / (SX * SZ)) | 0;
      const id = this.getBlock(x, y, z);
      if (!this.isTuftBlock(id)) { region.cells.delete(index); continue; }
      const count = this.tuftCountFor(x, y, z, id);
      if (count === 0) continue;
      region.slots.set(index, { start: verts, count });
      verts += count * VERTS_PER_TUFT;
    }
    if (verts === 0) return;
    const pos = new Float32Array(verts * 3);
    const col = new Float32Array(verts * 3);
    const sway = new Float32Array(verts);
    const index = verts > 65535 ? new Uint32Array(verts * 2) : new Uint16Array(verts * 2);
    for (let v = 0, i = 0; v < verts; v += 3, i += 6) {
      index[i] = v; index[i + 1] = v + 1; index[i + 2] = v + 2;
      index[i + 3] = v; index[i + 4] = v + 2; index[i + 5] = v + 1;
    }
    for (const [cell, slot] of region.slots) {
      const x = cell % SX;
      const z = ((cell / SX) | 0) % SZ;
      const y = (cell / (SX * SZ)) | 0;
      const id = this.getBlock(x, y, z);
      const tone = this.toneOf(id);
      const ground = this.groundAt(x, y, z);
      for (let k = 0; k < slot.count; k++) {
        writeTuft(pos, col, sway, slot.start + k * VERTS_PER_TUFT, x, y, z, k, tone, ground,
          this.tuftStyleFor(x, y, z, id, k));
      }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geometry.setAttribute('color', new THREE.BufferAttribute(col, 3));
    geometry.setAttribute('tuftSway', new THREE.BufferAttribute(sway, 1));
    geometry.setIndex(new THREE.BufferAttribute(index, 1));
    // Bounds cover every slot (hidden ones included) so tufts that appear
    // later are never culled; sway moves tips a few centimetres on top.
    geometry.computeBoundingSphere();
    geometry.boundingSphere.radius += SWAY_AMPLITUDE * 2;
    for (const [cell, slot] of region.slots) {
      const x = cell % SX;
      const z = ((cell / SX) | 0) % SZ;
      const y = (cell / (SX * SZ)) | 0;
      if (this.exposed(x, y, z)) region.tufts.add(cell);
      else {
        pos.fill(0, slot.start * 3, (slot.start + slot.count * VERTS_PER_TUFT) * 3);
        sway.fill(0, slot.start, slot.start + slot.count * VERTS_PER_TUFT);
      }
    }
    const mesh = new THREE.Mesh(geometry, this.material);
    mesh.name = `grass-tufts-${region.index}`;
    mesh.matrixAutoUpdate = false;
    mesh.receiveShadow = this.receiveShadow;
    mesh.userData.noShadow = true;
    mesh.visible = region.tufts.size > 0;
    region.mesh = mesh;
    this.group.add(mesh);
    // A real region now carries the program; the empty warm-up mesh can go quiet.
    if (this.warmMesh && mesh.visible) this.warmMesh.visible = false;
  }

  /**
   * Streaming: follow the completed detail chunks. New chunks get a region
   * (nearest the view first, a bounded number per frame); evicted chunks drop
   * theirs at once. Arena maps ignore this.
   */
  syncChunks(chunkStore, { budget = STREAM_BUILDS_PER_FRAME, radius = TUFT_STREAM_RADIUS } = {}) {
    if (!this.enabled || !this.streaming) return;
    if (!this.mapId && chunkStore?.mapId) this.mapId = chunkStore.mapId;
    const chunks = chunkStore.chunks;
    const view = chunkStore.viewChunk;
    // No chunk came or went, the view chunk is the same and nothing is left to grow: most frames.
    const { seen } = this;
    if (chunkStore.membership !== undefined && seen.membership === chunkStore.membership
      && view?.cx === seen.cx && view?.cz === seen.cz) return;
    const reach = (key) => {
      if (!view) return 0;
      const comma = key.indexOf(',');
      return Math.max(Math.abs(Number(key.slice(0, comma)) - view.cx), Math.abs(Number(key.slice(comma + 1)) - view.cz));
    };
    for (const [key, region] of this.streamed) {
      if (chunks.has(key) && reach(key) <= radius) continue;
      this.releaseRegion(region);
      this.streamed.delete(key);
    }
    const missing = [];
    for (const key of chunks.keys()) if (!this.streamed.has(key) && reach(key) <= radius) missing.push(key);
    seen.membership = missing.length > budget ? -1 : chunkStore.membership;
    seen.cx = view?.cx; seen.cz = view?.cz;
    if (!missing.length) return;
    if (view) {
      const distance = (key) => {
        const comma = key.indexOf(',');
        return (Number(key.slice(0, comma)) - view.cx) ** 2 + (Number(key.slice(comma + 1)) - view.cz) ** 2;
      };
      missing.sort((a, b) => distance(a) - distance(b));
    }
    for (let i = 0; i < missing.length && i < budget; i++) this.streamRegion(missing[i]);
  }

  /** Scan one detail chunk's columns for grass/scrub and lay out its region. */
  streamRegion(key) {
    const [cx, cz] = key.split(',').map(Number);
    const { sx: SX, sy: SY, sz: SZ } = this.dimensions;
    const region = { index: key, cells: new Set(), slots: new Map(), tufts: new Set(), mesh: null, queued: false };
    for (let z = cz * STREAM_REGION; z < Math.min(SZ, (cz + 1) * STREAM_REGION); z++) {
      for (let x = cx * STREAM_REGION; x < Math.min(SX, (cx + 1) * STREAM_REGION); x++) {
        for (let y = 0; y < SY; y++) {
          if (this.isTuftBlock(this.getBlock(x, y, z))) region.cells.add(this.cellIndex(x, y, z));
        }
      }
    }
    this.streamed.set(key, region);
    this.rebuildRegion(region);
    return region;
  }

  releaseRegion(region) {
    if (region.mesh) {
      this.group.remove(region.mesh);
      region.mesh.geometry.dispose();
      region.mesh = null;
    }
    region.queued = false;
    const at = this.dirty.indexOf(region);
    if (at >= 0) this.dirty.splice(at, 1);
  }

  /** Per frame: advance the sway clock and rebuild at most one dirty region. */
  update(dt) {
    if (!this.enabled) return;
    this.time += dt;
    this.uniforms.tuftTime.value = this.time;
    this.uniforms.tuftAmplitude.value = displaySettings().reducedMotion ? 0 : SWAY_AMPLITUDE;
    if (this.dirty.length > 0) this.rebuildRegion(this.dirty.shift());
  }

  /** Rebuild every queued region now (replay frames, captures). */
  flush() {
    while (this.dirty.length > 0) this.rebuildRegion(this.dirty.shift());
  }

  get stats() {
    let meshes = 0, tufts = 0;
    for (const region of this.streaming ? this.streamed.values() : this.regions) {
      if (region.mesh) meshes++;
      tufts += region.tufts.size;
    }
    return { meshes, cells: tufts, queued: this.dirty.length, regions: this.streaming ? this.streamed.size : this.regions.length };
  }

  dispose() {
    if (this.warmMesh) { this.group.remove(this.warmMesh); this.warmMesh.geometry.dispose(); this.warmMesh = null; }
    for (const region of [...this.regions, ...this.streamed.values()]) {
      if (region.mesh) region.mesh.geometry.dispose();
      region.mesh = null;
    }
    this.regions = [];
    this.streamed.clear();
    this.dirty.length = 0;
    this.parent.remove(this.group);
    this.material?.dispose();
  }
}
