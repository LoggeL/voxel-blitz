#!/usr/bin/env node
// Delivery pass over the Blender assets; run it after any asset export.
//
// Geometry: normals (1/1024) and UVs (1/8192) are rounded to a grid well below
// anything visible. The files keep their glTF layout, but brotli then finds
// clearly more redundancy. Positions stay bit for bit as exported: game code
// derives behaviour from them (the aiming stock tuck welds vertices and splits
// pieces by authored coordinates). PINNED_GEOMETRY is not touched at all: its
// test holds the runtime file byte-identical to the Blender export.
// Textures: the few large images that WebP shrinks noticeably get a `.webp`
// sibling and the glTF points at it. The JPEG/PNG originals stay: the Blender
// builders read them.
//
//   node tools/optimize-assets.mjs           rewrite (needs `cwebp` on PATH)
//   node tools/optimize-assets.mjs --check   exit 1 when something is not applied
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';

const PUBLIC = fileURLToPath(new URL('../public/', import.meta.url));
const BLENDER = `${PUBLIC}assets/blender/`;
const GRID = Object.freeze({ NORMAL: 1024, TEXCOORD_0: 8192, TEXCOORD_1: 8192 });
const PINNED_GEOMETRY = Object.freeze(['thunderbolt.gltf']);
const COMPONENTS = Object.freeze({ VEC2: 2, VEC3: 3 });
const FLOAT = 5126;

/** Paths below public/. Code that builds these URLs itself must ask for `.webp`. */
export const WEBP_TEXTURES = Object.freeze([
  'assets/blender/textures/thunderbolt-ceramic.png',
  'assets/blender/textures/archer-olive.jpg',
  'assets/blender/textures/archer-tan.jpg',
  'assets/blender/textures/palette/skipjack-shell.jpg',
  'assets/weapons/textures/stinger/rubber.jpg',
  'assets/weapons/textures/stinger/olive-paint.jpg',
  'assets/weapons/textures/stinger/brushed-steel.jpg',
]);

const webpPath = (path) => path.replace(/\.(png|jpe?g)$/, '.webp');

/** Round one asset's normals and UVs in place; returns whether any byte changed. */
function snapGeometry(document, bin) {
  let changed = false;
  for (const primitive of (document.meshes || []).flatMap((mesh) => mesh.primitives)) {
    for (const [name, index] of Object.entries(primitive.attributes)) {
      const accessor = document.accessors[index];
      const width = COMPONENTS[accessor.type];
      if (!GRID[name] || !width || accessor.componentType !== FLOAT) continue;
      const view = document.bufferViews[accessor.bufferView];
      const start = (view.byteOffset || 0) + (accessor.byteOffset || 0);
      const stride = view.byteStride || width * 4;
      for (let item = 0; item < accessor.count; item++) {
        for (let part = 0; part < width; part++) {
          const offset = start + item * stride + part * 4;
          const value = bin.readFloatLE(offset);
          const snapped = Math.round(value * GRID[name]) / GRID[name] || 0;
          if (Object.is(snapped, value)) continue;
          bin.writeFloatLE(snapped, offset);
          changed = true;
        }
      }
    }
  }
  return changed;
}

/** Point image URIs at their WebP sibling; returns how many were rewritten. */
function repointImages(document) {
  let changed = 0;
  for (const image of document.images || []) {
    if (!image.uri || !WEBP_TEXTURES.includes(`assets/blender/${image.uri}`)) continue;
    // Code and the loader's shared cache address textures by name (the old URI
    // when the exporter gave none), so only the URI changes.
    image.name ||= image.uri;
    image.uri = webpPath(image.uri);
    if (image.mimeType) image.mimeType = 'image/webp';
    changed++;
  }
  return changed;
}

export function optimizeAssets({ check = false } = {}) {
  const pending = [];
  for (const source of WEBP_TEXTURES) {
    const input = PUBLIC + source;
    const output = webpPath(input);
    if (check) {
      if (!existsSync(output)) pending.push(`missing ${webpPath(source)}`);
      continue;
    }
    execFileSync('cwebp', ['-quiet', '-q', '90', '-m', '6', '-sharp_yuv', input, '-o', output]);
  }
  for (const file of readdirSync(BLENDER).filter((name) => name.endsWith('.gltf'))) {
    const text = readFileSync(BLENDER + file, 'utf8');
    const document = JSON.parse(text);
    const buffer = document.buffers?.[0]?.uri;
    const bin = buffer ? readFileSync(BLENDER + buffer) : null;
    const snapped = Boolean(bin) && !PINNED_GEOMETRY.includes(file) && snapGeometry(document, bin);
    const images = repointImages(document);
    if (!snapped && !images) continue;
    pending.push(`${file}:${snapped ? ' unsnapped geometry' : ''}${images ? ` ${images} images` : ''}`);
    if (check) continue;
    if (snapped) writeFileSync(BLENDER + buffer, bin);
    if (images) writeFileSync(BLENDER + file, JSON.stringify(document) + (text.endsWith('\n') ? '\n' : ''));
  }
  return pending;
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  const check = process.argv.includes('--check');
  const pending = optimizeAssets({ check });
  if (check && pending.length) {
    console.error(`assets not optimized (run node tools/optimize-assets.mjs):\n  ${pending.join('\n  ')}`);
    process.exit(1);
  }
  console.log(check ? 'assets are optimized' : `optimized ${pending.length} assets`);
}
