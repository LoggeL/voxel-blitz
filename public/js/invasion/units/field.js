/**
 * Every Iron Choir body on the GPU: living units, the dying, wrecks and scrap.
 *
 * All parts of a unit type are one vertex buffer; which part a vertex belongs to is baked in, and its matrix comes
 * out of one float texture shared by everything on the field (the palette: three matrix rows and the look, per part).
 * So a type is one draw per level of detail however many parts and bodies it has, and the frame's motion is one small
 * texture upload. The front of the palette is written anew each frame for what moves; a body that lies still is
 * `park`ed in a block behind it and costs nothing until it moves again.
 *
 *   field.begin(camera)
 *   const at = field.open(count)                       room for the parts of a moving body, -1 when full
 *   field.part(at + i, matrix, flash, glow, dissolve, scorch)   or   field.none(at + i)
 *   field.show(type, at, x, y, z, radius, dist, scale, scrap)     draw the body at `at`; scrap = only the parts that stay
 *   const block = field.park()                         a fixed block (parts of one body) for part() / none(), or -1
 *   field.parked(block, count)                         after writing it; show() it with field.at(block) every frame
 *   field.release(block)
 *   field.end()                                        -> draw calls; the upload itself happens at the first of them
 */
import * as THREE from '../../vendor/three.module.js';
import { byLoad } from '../../engine/load-level.js';
import { createUnitMaterial } from './kit.js';
import { patchSoot } from './battle-damage.js';
import { piecesOf, simplify } from './lod.js';

const TEXELS = 4, STRIDE = TEXELS * 4;                       // per part
const WIDTH = 2048, PER_ROW = WIDTH / TEXELS;
const MOVING_ROWS = 14, BLOCK = 64, BLOCKS = 336;
const MOVING = MOVING_ROWS * PER_ROW, ROWS = MOVING_ROWS + Math.ceil(BLOCKS * BLOCK / PER_ROW);
const INSTANCES = MOVING / 8 + BLOCKS;

/** Cell sizes of the coarser copies in metres, and the share of a cell the outline may be off. */
const CELLS = [0.05, 0.11, 0.24], OFF = 0.4;
/** Triangles of a type that only gets the coarsest copy. */
const GIANT = 20000;
/** Height of the picture the error is reckoned for: a bit more than 1080p. */
const LINES = 1200;

const FETCH = `
  int unitAt = ( int( unitBase ) + ( int( unitSurf.w * 255.0 + 0.5 ) >> 2 ) ) * ${TEXELS};
  ivec2 unitTexel = ivec2( unitAt % ${WIDTH}, unitAt / ${WIDTH} );
  vec4 unitX = texelFetch( unitPalette, unitTexel, 0 );
  vec4 unitY = texelFetch( unitPalette, unitTexel + ivec2( 1, 0 ), 0 );
  vec4 unitZ = texelFetch( unitPalette, unitTexel + ivec2( 2, 0 ), 0 );`;
const PLACE = `
  transformed = vec3( dot( unitX, vec4( transformed, 1.0 ) ), dot( unitY, vec4( transformed, 1.0 ) ), dot( unitZ, vec4( transformed, 1.0 ) ) );`;
const INPUTS = `
attribute vec4 unitSurf;
attribute float unitBase;
uniform highp sampler2D unitPalette;`;

/** The unit material (kit.js) with the matrix and the look of a part out of the palette. */
function paletteMaterial(palette) {
  const { material, uniforms } = createUnitMaterial();
  patchSoot(material);
  const base = material.onBeforeCompile, key = material.customProgramCacheKey();
  material.onBeforeCompile = function (shader, renderer) {
    base.call(this, shader, renderer);
    shader.uniforms.unitPalette = palette;
    shader.vertexShader = shader.vertexShader
      .replace('attribute vec4 surf;', INPUTS)
      .replace('attribute vec4 instanceFx;', '')
      .replace('#include <beginnormal_vertex>', `${FETCH}
  vec4 instanceFx = texelFetch( unitPalette, unitTexel + ivec2( 3, 0 ), 0 );
  vec4 surf = vec4( unitSurf.xy, unitSurf.z * 4.0, float( int( unitSurf.w * 255.0 + 0.5 ) & 3 ) );
#include <beginnormal_vertex>
  objectNormal /= max( unitX.xyz * unitX.xyz + unitY.xyz * unitY.xyz + unitZ.xyz * unitZ.xyz, vec3( 1e-9 ) );
  objectNormal = vec3( dot( unitX.xyz, objectNormal ), dot( unitY.xyz, objectNormal ), dot( unitZ.xyz, objectNormal ) );`)
      .replace('#include <color_vertex>', '#include <color_vertex>\n  vColor *= 2.0;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>${PLACE}`);
  };
  material.customProgramCacheKey = () => `${key}-palette`;
  return { material, uniforms };
}

function paletteDepth(palette) {
  const material = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
  material.onBeforeCompile = shader => {
    shader.uniforms.unitPalette = palette;
    shader.vertexShader = shader.vertexShader.replace('#include <common>', `#include <common>${INPUTS}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>${FETCH}${PLACE}`);
  };
  material.customProgramCacheKey = () => 'invasion-unit-depth';
  return material;
}

/** One draw of a type: one level of detail of the whole body, or of the parts that stay as scrap. */
class Draw {
  constructor(field, pack, lod, scrap) {
    const range = pack.lods[lod], shadow = pack.lods[Math.max(1, lod)];
    this.all = scrap ? range.scrap : range.all;
    this.shadow = scrap ? shadow.scrapShadow : shadow.shadow;
    this.near = this.count = 0;
    this.bases = new Float32Array(INSTANCES);
    this.attribute = new THREE.InstancedBufferAttribute(new Float32Array(INSTANCES), 1);
    this.attribute.setUsage(THREE.DynamicDrawUsage);
    const geometry = this.geometry = new THREE.InstancedBufferGeometry();
    for (const name in pack.attributes) geometry.setAttribute(name, pack.attributes[name]);
    geometry.setIndex(pack.index);
    geometry.setAttribute('unitBase', this.attribute);
    geometry.setDrawRange(this.all.start, this.all.count);
    geometry.instanceCount = 0;
    const mesh = this.mesh = new THREE.Mesh(geometry, field.material);
    mesh.name = `invasion:${pack.id}:${scrap ? 'scrap' : 'body'}${lod}`;
    mesh.customDepthMaterial = field.depth;
    mesh.frustumCulled = false;
    mesh.matrixAutoUpdate = mesh.matrixWorldAutoUpdate = false;
    mesh.receiveShadow = true;
    mesh.visible = false;
    // Only the bodies inside the shadow map's box, and a shape without its fittings.
    mesh.onBeforeShadow = renderer => {
      field.flush(renderer);
      geometry.instanceCount = this.near;
      geometry.setDrawRange(this.shadow.start, this.shadow.count);
    };
    mesh.onAfterShadow = () => { geometry.instanceCount = this.count; geometry.setDrawRange(this.all.start, this.all.count); };
    mesh.onBeforeRender = renderer => field.flush(renderer);
  }

  add(base, near) {
    const { bases } = this;
    if (this.count >= INSTANCES) return;
    // The shadow casters first.
    if (near) { bases[this.count++] = bases[this.near]; bases[this.near++] = base; } else bases[this.count++] = base;
  }

  end() {
    const { mesh, count, bases } = this;
    mesh.visible = count > 0;
    if (!count) return 0;
    this.geometry.instanceCount = count;
    mesh.castShadow = this.near > 0 && this.shadow.count > 0;
    mesh.userData.noShadow = !mesh.castShadow;
    const list = this.attribute.array;
    let first = 0;
    while (first < count && list[first] === bases[first]) first++;
    if (first < count) {
      for (let i = first; i < count; i++) list[i] = bases[i];
      const [pending] = this.attribute.updateRanges;
      if (pending) pending.count = Math.max(pending.count, count); else this.attribute.addUpdateRange(0, count);
      this.attribute.needsUpdate = true;
    }
    return 1;
  }
}

export class UnitField {
  constructor(group) {
    this.group = group;
    this.data = new Float32Array(WIDTH * ROWS * 4);
    this.texture = new THREE.DataTexture(this.data, WIDTH, ROWS, THREE.RGBAFormat, THREE.FloatType);
    this.texture.name = 'invasion-unit-palette';
    this.texture.needsUpdate = true;
    this.palette = { value: this.texture };
    const { material, uniforms } = paletteMaterial(this.palette);
    this.material = material;
    this.uniforms = uniforms;
    this.depth = paletteDepth(this.palette);
    this.packs = [];
    this.draws = [];
    this.blocks = [];
    this.free = [];
    /** Parked blocks that were written and not sent yet, as [part, count] pairs. */
    this.pending = [];
    this.dirty = false;
    this.clear();
    this.pixel = 0;
    /** The sun's shadow map (engine/dynamic-shadows.js) or null: without it every body near enough casts. */
    this.shadows = null;
    this.stats = { bodies: 0, parts: 0, parked: 0 };
  }

  /**
   * One vertex and index buffer for a type (unit-type.js). Per level of detail the indices are sorted so that the
   * scrap, the shadow casters and the whole body are each one range.
   */
  pack(type) {
    const { parts } = type, rank = part => (part.shadow ? (type.scrap.has(part.i) ? 1 : 2) : type.scrap.has(part.i) ? 0 : 3);
    const order = parts.map((part, i) => ({ i, shadow: part.shadow })).sort((a, b) => rank(a) - rank(b));
    const sources = order.map(({ i }) => {
      const g = parts[i].geometry;
      return { position: g.getAttribute('position').array, normal: g.getAttribute('normal').array, color: g.getAttribute('color').array,
        surf: g.getAttribute('surf').array, index: g.index.array };
    });
    // A giant is all big plates: the finer copies would hardly be lighter, and take long to make.
    const giant = sources.reduce((n, source) => n + source.index.length, 0) > GIANT * 3;
    const pieces = sources.map(piecesOf), levels = [sources, ...CELLS.map((cell, k) => (giant && k < CELLS.length - 1 ? null : sources.map((source, i) => simplify(source, pieces[i], cell))))];
    let vertices = 0, indices = 0;
    for (const level of levels) for (const mesh of level ?? []) { vertices += mesh.position.length / 3; indices += mesh.index.length; }
    const position = new Float32Array(vertices * 3), normal = new Int16Array(vertices * 4), color = new Uint16Array(vertices * 4), surf = new Uint8Array(vertices * 4);
    const index = vertices > 65535 ? new Uint32Array(indices) : new Uint16Array(indices), lods = [];
    let v = 0, o = 0;
    for (const level of levels) {
      if (!level) { lods.push(lods.at(-1)); continue; }
      const from = [o, o, o, o, o];     // where each rank begins, and the end
      level.forEach((mesh, k) => {
        const n = mesh.position.length / 3, part = order[k].i * 4, r = rank(order[k]);
        position.set(mesh.position, v * 3);
        for (let i = 0; i < n; i++) {
          const a = i * 3, b = i * 4, q = (v + i) * 4;
          for (let e = 0; e < 3; e++) {
            normal[q + e] = Math.round(mesh.normal[a + e] * 32767);
            color[q + e] = Math.min(65535, Math.round(mesh.color[a + e] * 32767.5));
          }
          color[q + 3] = 32768;
          surf[q] = Math.round(mesh.surf[b] * 255); surf[q + 1] = Math.round(mesh.surf[b + 1] * 255);
          surf[q + 2] = Math.min(255, Math.round(mesh.surf[b + 2] * 63.75)); surf[q + 3] = part + mesh.surf[b + 3];
        }
        for (let i = 0; i < mesh.index.length; i++) index[o++] = mesh.index[i] + v;
        for (let e = r + 1; e < 5; e++) from[e] = o;
        v += n;
      });
      const range = (a, b) => ({ start: from[a], count: from[b] - from[a] });
      lods.push({ all: range(0, 4), scrap: range(0, 2), shadow: range(1, 3), scrapShadow: range(1, 2) });
    }
    const pack = { id: type.def.id, lods, draws: [], index: new THREE.BufferAttribute(index, 1), attributes: {
      position: new THREE.BufferAttribute(position, 3), normal: new THREE.BufferAttribute(normal, 4, true),
      color: new THREE.BufferAttribute(color, 4, true), unitSurf: new THREE.BufferAttribute(surf, 4, true) } };
    this.packs.push(pack);
    // The first draw exists from the start, so that the programs are compiled before anything walks (index.js).
    this._draw(pack, 0, false);
    return pack;
  }

  _draw(pack, lod, scrap) {
    const k = lod * 2 + (scrap ? 1 : 0);
    let draw = pack.draws[k];
    if (!draw) {
      pack.draws[k] = draw = new Draw(this, pack, lod, scrap);
      this.draws.push(draw);
      this.group.add(draw.mesh);
    }
    return draw;
  }

  begin(camera) {
    this.moving = 0;
    // Metres per pixel, one metre away; a scope brings the fine copies back.
    this.pixel = camera ? 2 / (camera.projectionMatrix.elements[5] * LINES) * byLoad(1, 1.5, 2.2, 3.2) : 0;
    for (const draw of this.draws) draw.count = draw.near = 0;
    this.stats.bodies = this.stats.parts = 0;
  }

  open(count) {
    const at = this.moving;
    if (at + count > MOVING) return -1;
    this.moving = at + count;
    return at;
  }

  part(at, e, flash, glow, dissolve, scorch) {
    const d = this.data, o = at * STRIDE;
    d[o] = e[0]; d[o + 1] = e[4]; d[o + 2] = e[8]; d[o + 3] = e[12];
    d[o + 4] = e[1]; d[o + 5] = e[5]; d[o + 6] = e[9]; d[o + 7] = e[13];
    d[o + 8] = e[2]; d[o + 9] = e[6]; d[o + 10] = e[10]; d[o + 11] = e[14];
    d[o + 12] = flash; d[o + 13] = glow; d[o + 14] = dissolve; d[o + 15] = scorch;
  }

  /** A part that is not drawn: all its corners fall together. */
  none(at) {
    this.data.fill(0, at * STRIDE, at * STRIDE + STRIDE);
  }

  /** The coarsest copy whose error stays under a pixel `dist` metres away. */
  lodAt(dist, scale = 1) {
    const error = dist * this.pixel / scale;
    let lod = 0;
    while (lod < CELLS.length && error > CELLS[lod] * OFF) lod++;
    return lod;
  }

  _casts(x, y, z, radius) {
    const s = this.shadows;
    if (!s) return true;
    const f = s.focus, a = s.axisX, b = s.axisY, dx = x - f.x, dy = y - f.y, dz = z - f.z;
    const reach = s.texel * s.size / 2 * byLoad(1, 1, 0.7, 0.5) + radius + 2;
    return Math.abs(dx * a.x + dy * a.y + dz * a.z) < reach && Math.abs(dx * b.x + dy * b.y + dz * b.z) < reach;
  }

  /** Draw the body whose parts begin at `at` this frame. */
  show(type, at, x, y, z, radius, dist, scale = 1, scrap = false) {
    this._draw(type.pack, this.lodAt(dist, scale), scrap).add(at, this._casts(x, y, z, radius));
    this.stats.bodies++;
  }

  park() { return this.free.length ? this.free.pop() : -1; }
  at(block) { return MOVING + block * BLOCK; }

  parked(block, count) {
    this.pending.push(this.at(block), count);
    this.dirty = true;
  }

  release(block) { if (block >= 0) this.free.push(block); }

  end() {
    this.stats.parts = this.moving;
    this.stats.parked = BLOCKS - this.free.length;
    if (this.moving) this.dirty = true;
    let draws = 0;
    for (const draw of this.draws) draws += draw.end();
    return draws;
  }

  /**
   * Send what was written, before the first draw that needs it. By hand: three.js reads the unpack state back from
   * the driver for a partial upload, and every such question waits for the GPU process.
   */
  flush(renderer) {
    if (!this.dirty) return;
    this.dirty = false;
    const { texture, data, pending } = this, live = renderer.properties.get(texture);
    // Never sent, or the kill cam ran for a while: three.js uploads it whole when it binds it.
    if (!live.__webglTexture || live.__version !== texture.version || pending.length > 200) texture.needsUpdate = true;
    else {
      const gl = renderer.getContext();
      renderer.state.bindTexture(gl.TEXTURE_2D, live.__webglTexture);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
      const send = (at, count) => gl.texSubImage2D(gl.TEXTURE_2D, 0, at % PER_ROW * TEXELS, Math.floor(at / PER_ROW),
        Math.min(count, PER_ROW) * TEXELS, Math.ceil(count / PER_ROW), gl.RGBA, gl.FLOAT, data, at * STRIDE);
      if (this.moving) send(0, this.moving);
      for (let i = 0; i < pending.length; i += 2) send(pending[i], pending[i + 1]);
    }
    pending.length = 0;
  }

  /** Forget every parked body. */
  clear() {
    this.moving = this.pending.length = 0;
    this.free.length = 0;
    for (let i = BLOCKS - 1; i >= 0; i--) this.free.push(i);
  }

  /** Link the depth program of the shadow pass, which renderer.compile() leaves out: drawn once in an empty scene. */
  warm(renderer) {
    const draw = this.draws[0];
    if (!draw || !renderer?.render || !renderer.shadowMap?.enabled) return;
    const scene = new THREE.Scene(), light = new THREE.DirectionalLight(0xffffff, 1), camera = new THREE.PerspectiveCamera(60, 1, 0.1, 1);
    light.castShadow = true;
    light.shadow.mapSize.set(16, 16);
    light.position.set(0, 20, 50);
    light.target.position.set(0, 0, 50);
    // Behind the camera: only the shadow pass sees it.
    const mesh = new THREE.Mesh(draw.geometry, new THREE.MeshBasicMaterial());
    mesh.customDepthMaterial = this.depth;
    mesh.castShadow = true;
    mesh.position.set(0, 0, 50);
    scene.add(light, light.target, mesh);
    const target = new THREE.WebGLRenderTarget(1, 1), previous = renderer.getRenderTarget(), count = draw.geometry.instanceCount;
    draw.geometry.instanceCount = 1;
    renderer.setRenderTarget(target);
    renderer.render(scene, camera);
    renderer.setRenderTarget(previous);
    draw.geometry.instanceCount = count;
    target.dispose();
    light.shadow.dispose();
    mesh.material.dispose();
  }

  dispose() {
    for (const draw of this.draws) { this.group.remove(draw.mesh); draw.geometry.dispose(); }
    this.draws.length = this.packs.length = 0;
    this.texture.dispose();
    this.material.dispose();
    this.depth.dispose();
  }
}
