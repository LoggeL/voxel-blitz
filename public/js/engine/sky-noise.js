// One tileable noise sheet shared by the sky (clouds, cirrus, overcast deck)
// and the water ripples, generated once from the world seed. Mip mapping does
// the distance filtering, so far clouds and far water never shimmer.
//   R  smooth value-noise fbm (cloud masses)
//   G  inverted Worley fbm (rounded cumulus billows)
//   B  a second, independent value fbm (domain warp, cirrus streaks)
// Every channel is standardised to mean 0.5 and the same spread, so a coverage
// threshold means the same share of sky on every channel mix.

import * as THREE from '../vendor/three.module.js';
import { mulberry32 } from '../../../shared/noise.js';
import { SEED } from '../../../shared/world/blocks.js';

export const SKY_NOISE_SIZE = 512;
const SPREAD = 0.18;

let pixels = null;

/** Add one octave of periodic value noise (`cells` lattice cells per sheet). */
function addValueOctave(out, size, cells, weight, rng) {
  const lattice = Float32Array.from({ length: cells * cells }, rng);
  const step = cells / size;
  for (let y = 0; y < size; y++) {
    const fy = y * step, iy = fy | 0;
    let ty = fy - iy; ty = ty * ty * (3 - 2 * ty);
    const row0 = iy * cells, row1 = ((iy + 1) % cells) * cells;
    for (let x = 0; x < size; x++) {
      const fx = x * step, ix = fx | 0;
      let tx = fx - ix; tx = tx * tx * (3 - 2 * tx);
      const next = (ix + 1) % cells;
      const a = lattice[row0 + ix] + (lattice[row0 + next] - lattice[row0 + ix]) * tx;
      const b = lattice[row1 + ix] + (lattice[row1 + next] - lattice[row1 + ix]) * tx;
      out[y * size + x] += (a + (b - a) * ty) * weight;
    }
  }
}

/** Add one octave of periodic inverted Worley noise (bright at cell centres). */
function addWorleyOctave(out, size, cells, weight, rng) {
  const points = Float32Array.from({ length: cells * cells * 2 }, rng);
  const step = cells / size;
  for (let y = 0; y < size; y++) {
    const fy = y * step, iy = fy | 0;
    for (let x = 0; x < size; x++) {
      const fx = x * step, ix = fx | 0;
      let best = 4;
      for (let oy = -1; oy <= 1; oy++) {
        const cy = iy + oy, row = ((cy + cells) % cells) * cells;
        for (let ox = -1; ox <= 1; ox++) {
          const cx = ix + ox, i = (row + (cx + cells) % cells) * 2;
          const dx = cx + points[i] - fx, dy = cy + points[i + 1] - fy;
          const d = dx * dx + dy * dy;
          if (d < best) best = d;
        }
      }
      out[y * size + x] += (1 - Math.min(1, Math.sqrt(best))) * weight;
    }
  }
}

function writeChannel(data, channel, values) {
  let sum = 0, squares = 0;
  for (const v of values) { sum += v; squares += v * v; }
  const mean = sum / values.length;
  const deviation = Math.sqrt(Math.max(1e-9, squares / values.length - mean * mean));
  const gain = SPREAD / deviation;
  for (let i = 0; i < values.length; i++) {
    data[i * 4 + channel] = Math.round(Math.min(1, Math.max(0, 0.5 + (values[i] - mean) * gain)) * 255);
  }
}

function buildPixels() {
  const size = SKY_NOISE_SIZE;
  const data = new Uint8Array(size * size * 4).fill(255);
  const rng = mulberry32(SEED ^ 0x5C1D0153);
  const fbm = (base, octaves, gain) => {
    const out = new Float32Array(size * size);
    for (let o = 0, weight = 1; o < octaves; o++, weight *= gain) addValueOctave(out, size, base << o, weight, rng);
    return out;
  };
  writeChannel(data, 0, fbm(4, 7, 0.55));
  const billows = new Float32Array(size * size);
  [[8, 0.62], [16, 0.26], [32, 0.12]].forEach(([cells, weight]) => addWorleyOctave(billows, size, cells, weight, rng));
  writeChannel(data, 1, billows);
  writeChannel(data, 2, fbm(6, 6, 0.55));
  return data;
}

/** A new texture over the shared pixels; the caller owns (and disposes) it. */
export function createSkyNoiseTexture() {
  pixels ??= buildPixels();
  const texture = new THREE.DataTexture(pixels, SKY_NOISE_SIZE, SKY_NOISE_SIZE, THREE.RGBAFormat, THREE.UnsignedByteType);
  texture.name = 'sky-noise';
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  return texture;
}
