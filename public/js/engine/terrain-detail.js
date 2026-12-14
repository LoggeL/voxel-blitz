// High/Ultra terrain materials. The 16 px tile stays the identity of every
// block: it is upsampled to DETAIL_PX edge-aware (joints, seams, strata, bolts
// and cutout holes keep their place and contrast, only the pixel steps inside
// one surface smooth out), then gets restrained grain, relief and gloss per
// material. Each layer ends on the tile's own mean colour, so High matches Low,
// debris and the far shell. Unlisted tiles (Minecraft, pool, Bikini Bottom,
// Ashfall rock) stay pixel art with the relief of their 16 px normals. Pure and
// deterministic (no Math.random), testable headless like the atlas. Painted
// detail wraps at the tile edge.

export const DETAIL_PX = 64;
const S = DETAIL_PX;
const MASK = S - 1;

function hash(a, b, c) {
  let v = Math.imul(a + 17, 374761393) ^ Math.imul(b + 29, 668265263) ^ Math.imul(c + 1, 1274126177);
  v = Math.imul(v ^ (v >>> 13), 1274126177);
  return ((v ^ (v >>> 16)) >>> 0) / 4294967296;
}

/** Wrapping value noise 0..1 with cx by cy lattice cells across `size` px. */
function noise(x, y, cx, cy, salt, size = S) {
  const gx = (x * cx) / size, gy = (y * cy) / size;
  const x0 = Math.floor(gx), y0 = Math.floor(gy);
  let fx = gx - x0, fy = gy - y0;
  fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy);
  const ax = ((x0 % cx) + cx) % cx, ay = ((y0 % cy) + cy) % cy;
  const bx = (ax + 1) % cx, by = (ay + 1) % cy;
  const top = hash(ax, ay, salt) + (hash(bx, ay, salt) - hash(ax, ay, salt)) * fx;
  const bottom = hash(ax, by, salt) + (hash(bx, by, salt) - hash(ax, by, salt)) * fx;
  return top + (bottom - top) * fy;
}

/**
 * Material class per TILE name; unlisted names stay crisp pixel art.
 * jx/jy: colour sample jitter in base texels (ragged natural patches; joints
 * and seams are never moved), sigma: colour
 * distance (0..255) up to which neighbouring texels blend, calm: how far lone
 * flecks (pebbles, flowers, grit) are pulled toward the tile mean so they stop
 * sparkling, bump: normal-map strength, gloss: sun glint.
 */
const CLASSES = {
  grass: { names: ['GRASS_TOP', 'MEADOW_TOP', 'DRY_GRASS_TOP'], jx: 0.8, jy: 0.8, sigma: 22, calm: 0.6, bump: 1.4 },
  wheat: { names: ['FIELD_WHEAT_TOP'], jx: 0, jy: 0.4, sigma: 20, bump: 1.6 },
  needles: { names: ['PINE_NEEDLES'], jx: 0.8, jy: 0.8, sigma: 20, calm: 0.3, bump: 1.4 },
  turfSide: { names: ['GRASS_SIDE', 'MEADOW_SIDE', 'DRY_GRASS_SIDE', 'FIELD_WHEAT_SIDE'], jx: 0.35, jy: 0.35, sigma: 18, calm: 0.3, bump: 1.8 },
  soil: { names: ['DIRT', 'MUD', 'SCORCHED_EARTH'], jx: 0.35, jy: 0.35, sigma: 22, calm: 0.4, bump: 2 },
  gravel: { names: ['GRAVEL'], jx: 0, jy: 0, sigma: 20, bump: 1.25, gloss: 0.18 },
  sand: { names: ['SAND', 'DUST_FLOOR', 'REDROCK_SAND'], jx: 0.6, jy: 0.6, sigma: 18, calm: 0.2, bump: 1.1 },
  asphalt: { names: ['ASPHALT', 'ASPHALT_PATCH', 'ASPHALT_SKID', 'REDROCK_ASPHALT_DUST'], jx: 0.6, jy: 0.6, sigma: 16, calm: 0.25, bump: 1.3, gloss: 0.16 },
  stone: { names: ['STONE'], jx: 0.4, jy: 0.4, sigma: 12, bump: 1.8, gloss: 0.13 },
  strata: {
    names: [
      'DUST_ROCK', 'REDROCK_STRATA', 'REDROCK_BAND', 'BEDROCK',
      'FRONTIER_CLIFF_STONE', 'FRONTIER_CLIFF_SHALE', 'FRONTIER_CLIFF_DARK',
      'REDROCK_CLIFF_RED', 'REDROCK_CLIFF_OCHRE', 'REDROCK_CLIFF_CREAM',
    ],
    jx: 0.45, jy: 0.15, sigma: 20, bump: 1.8, gloss: 0.09,
  },
  concrete: {
    names: [
      'CONCRETE', 'PALE', 'ARMOR_CONCRETE',
      'CONC_SLAB', 'CONC_JOINT_X', 'CONC_JOINT_Z', 'CONC_JOINT_XZ',
      'CONC_PATCH', 'CONC_STAIN', 'CONC_SEAM', 'RUNWAY_MARKING',
      'REDROCK_CONCRETE', 'REDROCK_CONC_JOINT_X', 'REDROCK_CONC_JOINT_Z', 'REDROCK_CONC_JOINT_XZ',
      'REDROCK_CONC_PATCH', 'REDROCK_CONC_STAIN', 'REDROCK_CONC_SEAM',
    ],
    jx: 0, jy: 0, sigma: 12, bump: 1.4, gloss: 0.05,
  },
  plaster: { names: ['DUST_PLASTER', 'WHITE_PLASTER', 'DUST_TRIM'], jx: 0.3, jy: 0.3, sigma: 30, calm: 0.35, bump: 1.2 },
  masonry: { names: ['BRICK', 'SOOT_BRICK', 'DUST_SANDSTONE', 'COBBLE_WALL'], jx: 0.16, jy: 0.16, sigma: 14, bump: 2.4 },
  roof: { names: ['TERRACOTTA_ROOF', 'ROOF'], jx: 0, jy: 0, sigma: 14, bump: 2.2 },
  tile: { names: ['DUST_TILE'], jx: 0, jy: 0, sigma: 14, bump: 2, gloss: 0.42 },
  sandbag: { names: ['BARRICADE'], jx: 0, jy: 0.2, sigma: 20, bump: 2 },
  plankH: { names: ['PLANK'], jx: 0, jy: 0, sigma: 12, bump: 1.7 },
  plankV: { names: ['TIMBER', 'DUST_WOOD'], jx: 0, jy: 0, sigma: 12, bump: 1.7 },
  bark: { names: ['WOOD_BARK'], jx: 0.3, jy: 0.1, sigma: 18, bump: 2 },
  birch: { names: ['BIRCH_LOG_SIDE'], jx: 0.12, jy: 0.12, sigma: 14, calm: 0.12, bump: 1.4 },
  endgrain: { names: ['WOOD_RINGS', 'BIRCH_LOG_TOP'], jx: 0.25, jy: 0.25, sigma: 16, bump: 1.2 },
  paint: { names: ['BUS_YELLOW', 'TRUCK_RED', 'YELLOW_SIDING', 'TEAL_SIDING', 'DUST_CRATE', 'ACCENT'], jx: 0, jy: 0, sigma: 10, bump: 1.6, gloss: 0.26 },
  cladding: { names: ['CORRUGATED_STEEL', 'FACADE_PANEL', 'FACADE_JOINT', 'FACADE_PILLAR', 'FACADE_BASE'], jx: 0, jy: 0, sigma: 12, bump: 1.7, gloss: 0.34 },
  rust: { names: ['RUST'], jx: 0, jy: 0.35, sigma: 18, bump: 1.8, gloss: 0.18 },
  plate: { names: ['METAL'], jx: 0, jy: 0, sigma: 12, bump: 2.2, gloss: 0.5 },
  leaves: { names: ['LEAVES', 'FRONTIER_LEAVES', 'PINE_LEAVES', 'REDROCK_SAGE'], jx: 0.45, jy: 0.45, sigma: 18, bump: 1.4, gloss: 0.1 },
};
const PIXEL = { jx: 0, jy: 0, sigma: 0 };
const CLASS_BY_NAME = new Map(Object.entries(CLASSES).flatMap(([kind, { names }]) => names.map((n) => [n, kind])));

export function materialClass(tileName) {
  return CLASS_BY_NAME.get(tileName) ?? 'pixel';
}

/** Per-tile gloss overrides (wet mud, damp cliff rock, oil stains, dusty tarmac). */
const GLOSS_BY_NAME = Object.freeze({
  MUD: 0.28,
  GRAVEL: 0.18,
  ASPHALT: 0.16,
  ASPHALT_PATCH: 0.14,
  ASPHALT_SKID: 0.19,
  REDROCK_ASPHALT_DUST: 0.07,
  STONE: 0.13,
  FRONTIER_CLIFF_STONE: 0.14,
  FRONTIER_CLIFF_DARK: 0.20,
  CONC_STAIN: 0.22,
  REDROCK_CONC_STAIN: 0.22,
  RUNWAY_MARKING: 0.10,
});

/** Manufactured panels: the shader gives every block of these its own tone. */
const PANEL = new Set(['cladding', 'plate', 'paint', 'rust']);

// Structure bits per base texel (atlas.js tileStructure).
const JOINT = 1;
const RING = 2;
const RAISED = 4;

/** Copy of one base layer with flecks far off the opaque mean pulled back. */
function calmedLayer(base, basePx, layer, calm) {
  const n = basePx * basePx;
  const out = Float32Array.from(base.subarray(layer * n * 4, (layer + 1) * n * 4));
  if (!calm) return out;
  const mean = [0, 0, 0];
  let solid = 0;
  for (let i = 0; i < n; i++) if (out[i * 4 + 3]) { solid++; for (let c = 0; c < 3; c++) mean[c] += out[i * 4 + c]; }
  for (let c = 0; c < 3; c++) mean[c] /= solid || 1;
  for (let i = 0; i < n; i++) {
    const d = Math.hypot(out[i * 4] - mean[0], out[i * 4 + 1] - mean[1], out[i * 4 + 2] - mean[2]);
    if (d < 40) continue;
    const t = calm * Math.min(1, (d - 40) / 30);
    for (let c = 0; c < 3; c++) out[i * 4 + c] += (mean[c] - out[i * 4 + c]) * t;
  }
  return out;
}

/**
 * Edge-aware upsample: bilinear between texels of the same structure whose
 * colour is close to the one under the pixel, so grain smooths into surfaces
 * while joints, flecks and stripes keep hard edges. Alpha is the exact base
 * coverage (cutout readability).
 */
function resample(src, structure, basePx, spec, salt, color, bits, alpha) {
  const k = S / basePx;
  const wrap = (v) => ((v % basePx) + basePx) % basePx;
  const texel = (x, y) => wrap(y) * basePx + wrap(x);
  const falloff = spec.sigma ? 1 / (2 * spec.sigma * spec.sigma) : 0;
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const i = y * S + x;
      const own = texel((x / k) | 0, (y / k) | 0);
      alpha[i] = src[own * 4 + 3];
      let u = (x + 0.5) / k, v = (y + 0.5) / k;
      if (spec.jx) u += (noise(x, y, 11, 11, salt + 1) - 0.5) * 2 * spec.jx;
      if (spec.jy) v += (noise(x, y, 11, 11, salt + 2) - 0.5) * 2 * spec.jy;
      let near = texel(Math.floor(u), Math.floor(v));
      // Jitter moves colour inside one surface only: joints stay where the tile has them.
      if (!src[near * 4 + 3] || (structure && structure[near] !== structure[own])) near = own;
      bits[i] = structure ? structure[own] : 0;
      if (!falloff) {
        for (let c = 0; c < 3; c++) color[i * 3 + c] = src[own * 4 + c];
        continue;
      }
      const gx = u - 0.5, gy = v - 0.5;
      const x0 = Math.floor(gx), y0 = Math.floor(gy), fx = gx - x0, fy = gy - y0;
      let r = 0, g = 0, b = 0, total = 0;
      for (let n = 0; n < 4; n++) {
        const t = texel(x0 + (n & 1), y0 + (n >> 1));
        if (!src[t * 4 + 3] || (structure && structure[t] !== bits[i])) continue;
        const dr = src[t * 4] - src[near * 4], dg = src[t * 4 + 1] - src[near * 4 + 1], db = src[t * 4 + 2] - src[near * 4 + 2];
        const w = ((n & 1) ? fx : 1 - fx) * ((n >> 1) ? fy : 1 - fy) * Math.exp(-(dr * dr + dg * dg + db * db) * falloff);
        r += src[t * 4] * w; g += src[t * 4 + 1] * w; b += src[t * 4 + 2] * w; total += w;
      }
      if (total < 1e-3) { r = src[near * 4]; g = src[near * 4 + 1]; b = src[near * 4 + 2]; total = 1; }
      color[i * 3] = r / total; color[i * 3 + 1] = g / total; color[i * 3 + 2] = b / total;
    }
  }
}

function paintLayer(base, basePx, name, layer, structure, color, height, alpha, bits) {
  const kind = materialClass(name);
  const spec = CLASSES[kind] ?? PIXEL;
  const salt = layer * 31;
  const src = calmedLayer(base, basePx, layer, spec.calm);
  resample(src, structure, basePx, spec, salt, color, bits, alpha);
  const px = (x, y) => (y & MASK) * S + (x & MASK);
  const each = (fn) => { for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) fn(y * S + x, x, y); };
  const lum = (i) => (color[i * 3] * 0.299 + color[i * 3 + 1] * 0.587 + color[i * 3 + 2] * 0.114) / 255;

  // Pixel art stays flat colour; its relief comes from the 16 px normals.
  if (kind === 'pixel') return;

  // Relief: recess joints and seams, round the edges beside them and lift bolts
  // and slats.
  each((i, x, y) => {
    let h = 0.5;
    if (bits[i] & JOINT) h -= 0.34;
    else if (bits[i] & RING) h -= 0.1;
    else if (structure) {
      let d = 4;
      for (let r = 1; r < d; r++) {
        if ((bits[px(x + r, y)] | bits[px(x - r, y)] | bits[px(x, y + r)] | bits[px(x, y - r)]) & JOINT) d = r;
      }
      h -= (4 - d) * 0.05;
    }
    if (bits[i] & RAISED) h += 0.18;
    height[i] = h;
  });

  const shade = (i, mul, dh = 0) => {
    color[i * 3] *= mul; color[i * 3 + 1] *= mul; color[i * 3 + 2] *= mul; height[i] += dh;
  };
  /** Per-texel speckle; relief stays small so lit surfaces do not shimmer. */
  const grain = (amount, relief = 0) => each((i, x, y) => {
    const g = hash(x, y, salt + 3) - 0.5;
    shade(i, 1 + g * amount, g * relief);
  });
  const cloud = (cx, cy, amount, relief, s) => each((i, x, y) => {
    const n = noise(x, y, cx, cy, salt + s) - 0.5;
    shade(i, 1 + n * amount, n * relief);
  });
  /** Rounded stones/pores: radius r0..r1, tone multiplier m0..m1, bump height. */
  const dots = (count, r0, r1, m0, m1, bump, s, where = null) => {
    for (let n = 0; n < count; n++) {
      const cx = (hash(n, 1, salt + s) * S) | 0, cy = (hash(n, 2, salt + s) * S) | 0;
      const r = r0 + hash(n, 3, salt + s) * (r1 - r0);
      const tone = m0 + hash(n, 4, salt + s) * (m1 - m0);
      const reach = Math.ceil(r);
      for (let dy = -reach; dy <= reach; dy++) {
        for (let dx = -reach; dx <= reach; dx++) {
          const d = Math.hypot(dx, dy) / r, i = px(cx + dx, cy + dy);
          if (d <= 1 && (!where || where(i))) shade(i, tone, bump * Math.sqrt(1 - d * d));
        }
      }
    }
  };
  /** Blades drawn over the surface, coloured by the texel they grow from. */
  const blades = (count, len0, len1, tone0, tone1, angleAt, where = null) => {
    const from = color.slice();
    for (let n = 0; n < count; n++) {
      const sx = (hash(n, 1, salt + 4) * S) | 0, sy = (hash(n, 2, salt + 4) * S) | 0;
      const root = sy * S + sx;
      if (where && !where(root)) continue;
      const a = angleAt(hash(n, 3, salt));
      const len = len0 + hash(n, 4, salt) * (len1 - len0);
      const tone = tone0 + hash(n, 5, salt) * (tone1 - tone0);
      for (let t = 0; t < len; t++) {
        const i = px(Math.round(sx + Math.cos(a) * t), Math.round(sy + Math.sin(a) * t));
        if (where && !where(i)) break;
        const lift = tone * (0.93 + 0.14 * (t / len));
        for (let c = 0; c < 3; c++) color[i * 3 + c] = from[root * 3 + c] * lift;
        height[i] = 0.45 + 0.28 * (t / len) * tone;
      }
    }
  };

  /** Relief that follows the tile's own light and dark beds. */
  const emboss = (amount) => {
    let mean = 0;
    for (let i = 0; i < S * S; i++) mean += lum(i) / (S * S);
    each((i) => { height[i] += (lum(i) - mean) * amount; });
  };

  if (kind === 'grass') {
    const flower = (o) => name === 'MEADOW_TOP' && base[o] >= 210 && base[o + 1] >= 185;
    const k = S / basePx;
    if (name === 'MEADOW_TOP') {
      // Blades take their root's colour: flower texels turn to grass first, or
      // every flower would smear into pale streaks.
      const turf = [0, 0, 0];
      let count = 0;
      for (let t = 0; t < basePx * basePx; t++) {
        const o = (layer * basePx * basePx + t) * 4;
        if (flower(o)) continue;
        count++;
        for (let c = 0; c < 3; c++) turf[c] += base[o + c];
      }
      each((i, x, y) => {
        const o = (layer * basePx * basePx + ((y / k) | 0) * basePx + ((x / k) | 0)) * 4;
        if (flower(o)) for (let c = 0; c < 3; c++) color[i * 3 + c] = turf[c] / count;
      });
    }
    each((i) => shade(i, 0.95, -0.05));
    blades(520, 3, 7, 0.86, 1.22, (r) => r * Math.PI * 2);
    cloud(5, 5, 0.08, 0, 12);
    if (name === 'MEADOW_TOP') {
      // The meadow's flowers survive the blades: small round heads, a bit muted.
      for (let t = 0; t < basePx * basePx; t++) {
        const o = (layer * basePx * basePx + t) * 4;
        if (!flower(o)) continue;
        const cx = (t % basePx) * k + 1 + ((hash(t, 1, salt) * 2) | 0), cy = ((t / basePx) | 0) * k + 1 + ((hash(t, 2, salt) * 2) | 0);
        for (let dy = -1; dy <= 2; dy++) {
          for (let dx = -1; dx <= 2; dx++) {
            if ((dx === -1 || dx === 2) && (dy === -1 || dy === 2)) continue;
            const i = px(cx + dx, cy + dy);
            for (let c = 0; c < 3; c++) color[i * 3 + c] += (base[o + c] - color[i * 3 + c]) * 0.7;
            height[i] = 0.62;
          }
        }
      }
    }
  } else if (kind === 'needles') {
    blades(420, 4, 8, 0.84, 1.2, (r) => r * Math.PI * 2);
    grain(0.06);
  } else if (kind === 'wheat') {
    // Drill rows stay straight: stalks only grow along their own row.
    const row = (i) => !(bits[i] & JOINT);
    cloud(9, 9, 0.1, 0.1, 4);
    blades(420, 4, 9, 0.88, 1.16, (r) => Math.PI / 2 + (r - 0.5) * 0.35, row);
    dots(90, 0.8, 1.4, 1.06, 1.2, 0.15, 5, row);
  } else if (kind === 'turfSide') {
    // Hanging blades on the green lip, quiet clods in the soil below it.
    const green = new Uint8Array(S * S);
    each((i) => { green[i] = color[i * 3 + 1] > color[i * 3] * 1.02 || (lum(i) > 0.5 && color[i * 3 + 1] > color[i * 3] * 0.7) ? 1 : 0; });
    cloud(7, 7, 0.1, 0.15, 4);
    grain(0.08, 0.05);
    dots(24, 0.8, 1.8, 0.92, 1.08, 0.1, 11, (i) => !green[i]);
    blades(240, 3, 7, 0.84, 1.22, (r) => Math.PI / 2 + (r - 0.5) * 0.7, (i) => green[i]);
  } else if (kind === 'soil') {
    // Clods stay shallow: deep round ones turn a dirt wall into sponge.
    cloud(6, 6, 0.12, 0.2, 4); cloud(15, 15, 0.08, 0.14, 5); grain(0.09, 0.05);
    dots(18, 0.8, 1.9, 0.94, 1.07, 0.1, 6);
  } else if (kind === 'gravel') {
    // Loose stones on grit: uneven sizes and angles, none on a visible grid, each
    // in the tone of the tile texel under its centre (restrained for distance).
    const mean = [0, 0, 0];
    for (let i = 0; i < S * S; i++) for (let c = 0; c < 3; c++) mean[c] += color[i * 3 + c] / (S * S);
    each((i) => { for (let c = 0; c < 3; c++) color[i * 3 + c] += (mean[c] * 0.9 - color[i * 3 + c]) * 0.75; height[i] = 0.4; });
    for (let n = 0; n < 150; n++) {
      const large = n < 49;
      // Large stones come from a loose 7x7 spread so no bare patch opens up.
      const mx = large ? ((n % 7) + hash(n, 1, salt + 5) * 1.6 - 0.3) * (S / 7) : hash(n, 1, salt + 5) * S;
      const my = large ? (((n / 7) | 0) + hash(n, 2, salt + 5) * 1.6 - 0.3) * (S / 7) : hash(n, 2, salt + 5) * S;
      const rx = large ? 2.6 + hash(n, 3, salt + 5) * 2.8 : 1.1 + hash(n, 3, salt + 5) * 1.5;
      const ry = rx * (0.55 + hash(n, 4, salt + 5) * 0.35);
      const a = hash(n, 5, salt + 5) * Math.PI, cos = Math.cos(a), sin = Math.sin(a);
      const from = ((((my / S * basePx) | 0) + basePx) % basePx) * basePx + ((((mx / S * basePx) | 0) + basePx) % basePx);
      const dome = 0.18 + hash(n, 6, salt + 5) * 0.2;
      const reach = Math.ceil(rx) + 1;
      for (let dy = -reach; dy <= reach; dy++) {
        for (let dx = -reach; dx <= reach; dx++) {
          const x = Math.round(mx) + dx, y = Math.round(my) + dy;
          const u = (x - mx) * cos + (y - my) * sin, v = (y - my) * cos - (x - mx) * sin;
          const d = Math.hypot(u / rx, v / ry) + (noise(x & MASK, y & MASK, 22, 22, salt + 9) - 0.5) * 0.35;
          if (d > 1) continue;
          const i = px(x, y);
          for (let c = 0; c < 3; c++) color[i * 3 + c] = mean[c] + (src[from * 4 + c] - mean[c]) * 0.75;
          height[i] = 0.46 + dome * Math.sqrt(Math.max(0, 1 - d * d));
        }
      }
    }
    grain(0.08, 0.04);
  } else if (kind === 'sand') {
    each((i, x, y) => {
      const ripple = Math.sin(((y + noise(x, y, 4, 4, salt + 4) * 18) / S) * Math.PI * 2 * 5);
      shade(i, 1 + ripple * 0.012, ripple * 0.04);
    });
    cloud(7, 7, 0.04, 0.05, 5); grain(0.075, 0.07);
    dots(14, 0.7, 1.4, 0.86, 1.1, 0.15, 6);
  } else if (kind === 'asphalt') {
    // Aggregate stays low: bright bumps sparkle along a runway in motion.
    grain(0.09, 0.035); dots(32, 0.8, 1.5, 0.92, 1.08, 0.07, 5); cloud(5, 5, 0.07, 0, 6);
  } else if (kind === 'stone') {
    cloud(5, 5, 0.1, 0.24, 4); cloud(13, 13, 0.07, 0.16, 5); grain(0.055, 0.04); emboss(0.6);
    dots(7, 0.8, 1.6, 0.86, 0.93, -0.18, 6, (i) => !bits[i]);
  } else if (kind === 'strata') {
    // Granular sedimentary rock whose beds are the tile's own: luminance blurred
    // along the layer (grain drops out) deepens and embosses them. No round pits
    // (reads as cork) and no long fibres (reads as wood).
    const soft = lum(0) > 0.62 ? 0.6 : 1; // the pale cap rock stays smoother
    const bed = new Float32Array(S * S);
    let mean = 0;
    each((i, x, y) => {
      for (let dx = -6; dx <= 6; dx++) bed[i] += lum(px(x + dx, y)) / 13;
      mean += bed[i] / (S * S);
    });
    each((i) => { const d = bed[i] - mean; shade(i, 1 + d * 0.9 * soft, d * 4.5 * soft); });
    cloud(15, 19, 0.05 * soft, 0.13 * soft, 5); cloud(27, 31, 0.045 * soft, 0.07 * soft, 6);
    grain(0.065 * soft, 0.04);
  } else if (kind === 'concrete') {
    cloud(3, 3, 0.04, 0.02, 4); cloud(11, 11, 0.04, 0.07, 5); grain(0.05, 0.04);
    dots(7, 0.7, 1.3, 0.9, 0.95, -0.18, 6, (i) => !bits[i]);
  } else if (kind === 'plaster') {
    cloud(5, 5, 0.035, 0.16, 4); cloud(12, 9, 0.025, 0.1, 5); grain(0.03, 0.025);
    dots(6, 0.7, 1.2, 0.92, 0.96, -0.14, 6);
  } else if (kind === 'masonry') {
    const body = (i) => !(bits[i] & JOINT);
    cloud(7, 7, 0.09, 0.14, 4); cloud(5, 22, 0.05, 0.1, 5); grain(0.075, 0.05);
    dots(16, 0.7, 1.7, 0.86, 0.94, -0.16, 6, body);
  } else if (kind === 'roof') {
    // Each tile of a course curves a little, so the rows catch light like shingles.
    each((i, x, y) => {
      if (bits[i] & JOINT) return;
      const course = (y / 16) | 0;
      height[i] += Math.sin((((x + (course & 1) * 8) % 16) / 16) * Math.PI) * 0.14 - ((y % 16) / 16) * 0.06;
    });
    cloud(9, 9, 0.06, 0.05, 4); grain(0.045, 0.03);
  } else if (kind === 'tile') {
    cloud(5, 5, 0.04, 0.02, 4); grain(0.018);
  } else if (kind === 'sandbag') {
    // Stuffed hessian: each 4-texel row bulges, with a basket weave and stitches.
    each((i, x, y) => {
      const ly = y % 16;
      const weave = ((x >> 1) + (y >> 1)) & 1 ? 0.016 : -0.016;
      if (bits[i] & JOINT) { if (x % 7 < 2) shade(i, 1.16, 0.1); return; }
      const bulge = Math.sin(((ly + 0.5) / 13) * Math.PI);
      height[i] = 0.24 + bulge * 0.52;
      shade(i, 0.95 + bulge * 0.08 + weave, weave * 0.4);
    });
    cloud(6, 6, 0.08, 0.06, 4); grain(0.035);
  } else if (kind === 'plankH' || kind === 'plankV' || kind === 'bark') {
    const across = kind === 'plankH';
    const strength = kind === 'bark' ? 1.5 : 1;
    each((i, x, y) => {
      if (kind !== 'bark' && bits[i] & JOINT) return;
      const along = across ? x : y, cross = across ? y : x;
      // Sawn boards are slightly crowned between their seams (4 base texels).
      if (kind !== 'bark') height[i] += Math.sin((((cross % 16) + 0.5) / 13) * Math.PI) * 0.12;
      const fibre = noise(along, cross, 3, 24, salt + 4) - 0.5;
      const pore = noise(along, cross, 8, 44, salt + 5) - 0.5;
      shade(i, 1 + (fibre * 0.15 + pore * 0.08) * strength, (fibre * 0.2 + pore * 0.08) * strength);
    });
    grain(0.045, 0.02);
  } else if (kind === 'birch') {
    // Smooth paper bark: faint horizontal peel lines; the dark marks sit deeper.
    each((i) => { if (lum(i) < 0.5) height[i] -= 0.14; });
    cloud(4, 30, 0.07, 0.1, 4); grain(0.035, 0.02);
  } else if (kind === 'endgrain') {
    // The tile has its own rings and bark rim; more rings would run across the
    // birch bark and beat against them.
    cloud(9, 9, 0.05, 0.03, 4); grain(0.05, 0.02);
  } else if (kind === 'paint') {
    // Sprayed boards: only orange peel and sun fade, so the paint stays clean.
    cloud(4, 4, 0.04, 0, 4); cloud(18, 18, 0.025, 0.05, 5); grain(0.018);
  } else if (kind === 'cladding') {
    // Ribbed sheet: a rounded profile across the ribs, brushed, faint runoff.
    each((i, x, y) => {
      const runoff = Math.max(0, noise(x, y, 20, 3, salt + 6) - 0.62);
      shade(i, 1 - runoff * 0.22);
      height[i] += Math.sin(((x + 0.5) / 16) * Math.PI * 2) * 0.07;
    });
    cloud(36, 3, 0.05, 0.02, 4); cloud(4, 4, 0.04, 0, 5); grain(0.028, 0.012);
  } else if (kind === 'rust') {
    // Corrugated steel: four rounded ribs per block as in the 16 px tile;
    // oxide stays where the tile has it, with a ragged, flaking surface.
    each((i, x, y) => {
      const rib = Math.sin(((x + 0.5) / 16) * Math.PI * 2);
      height[i] = 0.5 + rib * 0.24 - (bits[i] & JOINT ? 0.2 : 0);
      if (color[i * 3] > color[i * 3 + 2] * 1.12) {
        const flake = noise(x, y, 26, 26, salt + 5) - 0.5;
        shade(i, 1 + flake * 0.18, flake * 0.18);
      }
    });
    cloud(24, 3, 0.07, 0.02, 4); grain(0.065, 0.03);
  } else if (kind === 'plate') {
    // The tile's 2x2 steel panels; each square pixel bolt becomes a domed rivet
    // with a catch-light up left and its shadow down right.
    const k = S / basePx;
    each((i, x, y) => {
      const tx = (x / k) | 0, ty = (y / k) | 0, bx = tx % 8, by = ty % 8;
      if (Math.abs(bx - 6) > 1 || Math.abs(by - 2) > 1) return;
      const at = (ax, ay, c) => src[((ty - by + ay) * basePx + tx - bx + ax) * 4 + c];
      const dx = (x % (8 * k)) + 0.5 - 6.5 * k, dy = (y % (8 * k)) + 0.5 - 2.5 * k;
      const d = Math.hypot(dx, dy), head = 4.2;
      let light = 0, dark = 0;
      if (d <= head) light = Math.hypot(dx + 1.3, dy + 1.3) < 1.9 ? 1 : 0.4;
      else if (Math.hypot(dx - 1.2, dy - 1.2) <= head + 0.5) dark = 0.9;
      else if (d <= head + 0.9) dark = 0.35;
      for (let c = 0; c < 3; c++) {
        const panel = at(4, 4, c);
        color[i * 3 + c] = panel + (at(6, 2, c) - panel) * light + (at(5, 2, c) - panel) * dark;
      }
      height[i] = d <= head ? 0.5 + 0.34 * Math.sqrt(1 - (d / head) ** 2) : 0.5;
    });
    cloud(3, 40, 0.07, 0.03, 4); cloud(5, 5, 0.06, 0, 5); grain(0.03, 0.012);
  } else if (kind === 'leaves') {
    // Same cutout holes; each clump breaks into leaflets that point every way.
    const leaflets = [];
    for (let n = 0; n < 60; n++) {
      const gx = n % 8, gy = (n / 8) | 0;
      const a = hash(n, 3, salt) * Math.PI;
      leaflets.push([(gx + hash(n, 1, salt)) * 8, (gy + hash(n, 2, salt)) * 8.5, Math.cos(a), Math.sin(a), 0.9 + hash(n, 4, salt) * 0.22]);
    }
    const wrapped = (v) => v - Math.round(v / S) * S;
    each((i, x, y) => {
      let best = Infinity, second = Infinity, leaf = null, across = 0;
      for (const l of leaflets) {
        const dx = wrapped(x - l[0]), dy = wrapped(y - l[1]);
        if (dx > 12 || dx < -12 || dy > 12 || dy < -12) continue;
        const u = dx * l[2] + dy * l[3], v = dy * l[2] - dx * l[3];
        const d = u * u * 0.5 + v * v * 1.5;
        if (d < best) { second = best; best = d; leaf = l; across = v; } else if (d < second) second = d;
      }
      if (!leaf) return;
      const edge = Math.sqrt(second) - Math.sqrt(best) < 1;
      // Gentle edges and midribs: stronger ones sparkle across a whole canopy.
      const tone = edge ? 0.91 : 1 + (leaf[4] - 1) * 0.7 + (Math.abs(across) < 0.6 ? 0.05 : 0);
      shade(i, tone, edge ? -0.09 : 0.11 * Math.max(0, 1 - best / 40));
    });
    grain(0.045, 0.012);
  }
}

/**
 * Normal x/y of a pixel-art layer at DETAIL_PX: its 16 px normals blended the
 * way Low/Medium filtering samples them (clamped at the face edge).
 */
function pixelNormal(normals, basePx, layer, x, y, out) {
  const clamp = (v) => Math.min(basePx - 1, Math.max(0, v));
  const u = clamp((x + 0.5) * basePx / S - 0.5), v = clamp((y + 0.5) * basePx / S - 0.5);
  const x0 = u | 0, y0 = v | 0, x1 = clamp(x0 + 1), y1 = clamp(y0 + 1), fx = u - x0, fy = v - y0;
  const row0 = (layer * basePx + y0) * basePx, row1 = (layer * basePx + y1) * basePx;
  for (let c = 0; c < 3; c++) {
    const a = normals[(row0 + x0) * 4 + c], b = normals[(row1 + x0) * 4 + c];
    const top = a + (normals[(row0 + x1) * 4 + c] - a) * fx;
    const bottom = b + (normals[(row1 + x1) * 4 + c] - b) * fx;
    out[c] = (top + (bottom - top) * fy) / 255 * 2 - 1;
  }
}

/**
 * base: RGBA8 layers of basePx tiles; names[layer] is the TILE name (or
 * undefined); structure(layer) returns the texel structure bits or null;
 * normals are the layers' basePx normals (flat pixel art without them).
 * Returns DETAIL_PX albedo and surface (normal xy, panel, gloss) layers.
 */
export function paintDetailLayers(base, basePx, names, structure = () => null, normals = null) {
  const layers = base.length / (basePx * basePx * 4);
  const albedo = new Uint8Array(S * S * 4 * layers);
  const surface = new Uint8Array(S * S * 4 * layers);
  const color = new Float32Array(S * S * 3), height = new Float32Array(S * S);
  const alpha = new Uint8Array(S * S), bits = new Uint8Array(S * S);
  const normal = [0, 0, 1]; // reused per texel; flat until written
  for (let layer = 0; layer < layers; layer++) {
    if (!names[layer]) continue;
    const kind = materialClass(names[layer]);
    normal[0] = normal[1] = 0; normal[2] = 1;
    paintLayer(base, basePx, names[layer], layer, structure(layer), color, height, alpha, bits);
    // The tile's own mean colour: High must not drift brighter or warmer than
    // Low. Cutout holes take that mean, so filtering never pulls in black.
    const want = [0, 0, 0], have = [0, 0, 0];
    let wanted = 0, solid = 0;
    for (let i = 0; i < basePx * basePx; i++) {
      const o = (layer * basePx * basePx + i) * 4;
      if (!base[o + 3]) continue;
      wanted++;
      for (let c = 0; c < 3; c++) want[c] += base[o + c];
    }
    for (let i = 0; i < S * S; i++) {
      if (!alpha[i]) continue;
      solid++;
      for (let c = 0; c < 3; c++) have[c] += color[i * 3 + c];
    }
    const mean = want.map((v) => v / (wanted || 1));
    const gain = mean.map((v, c) => (kind === 'pixel' || !have[c] ? 1 : v / (have[c] / solid)));
    const relief = CLASSES[kind]?.bump ?? 0;
    const gloss = GLOSS_BY_NAME[names[layer]] ?? CLASSES[kind]?.gloss ?? 0.03;
    for (let y = 0; y < S; y++) {
      for (let x = 0; x < S; x++) {
        const i = y * S + x;
        const o = (layer * S * S + i) * 4;
        for (let c = 0; c < 3; c++) {
          const v = Math.round(alpha[i] || !solid ? color[i * 3 + c] * gain[c] : mean[c]);
          albedo[o + c] = v > 255 ? 255 : v < 0 ? 0 : v;
        }
        albedo[o + 3] = alpha[i];
        // Same convention as paintTerrainNormals: +Y follows image rows down.
        // Only x and y are stored (the shader rebuilds z); blue flags panels.
        if (kind !== 'pixel') {
          normal[0] = -(height[y * S + ((x + 1) & MASK)] - height[y * S + ((x - 1) & MASK)]) * relief;
          normal[1] = -(height[((y + 1) & MASK) * S + x] - height[((y - 1) & MASK) * S + x]) * relief;
          normal[2] = 1;
        } else if (normals) pixelNormal(normals, basePx, layer, x, y, normal);
        const len = Math.hypot(normal[0], normal[1], normal[2]);
        surface[o] = Math.round((normal[0] / len * 0.5 + 0.5) * 255);
        surface[o + 1] = Math.round((normal[1] / len * 0.5 + 0.5) * 255);
        surface[o + 2] = PANEL.has(kind) ? 255 : 0;
        // Wear breaks the gloss up in 4 px patches.
        surface[o + 3] = Math.round(255 * Math.min(1, gloss * (0.6 + hash(x >> 2, y >> 2, layer) * 0.8)));
      }
    }
  }
  return { albedo, surface };
}

export const MACRO_PX = 128;

/** World-space variation sheet: R broad patches, G mid blotches, B runoff streaks. */
export function paintMacroNoise() {
  const data = new Uint8Array(MACRO_PX * MACRO_PX * 4);
  const n = (x, y, cx, cy, salt) => noise(x, y, cx, cy, salt, MACRO_PX);
  for (let y = 0; y < MACRO_PX; y++) {
    for (let x = 0; x < MACRO_PX; x++) {
      const o = (y * MACRO_PX + x) * 4;
      data[o] = 255 * (n(x, y, 4, 4, 901) * 0.6 + n(x, y, 9, 9, 902) * 0.28 + n(x, y, 23, 23, 903) * 0.12);
      data[o + 1] = 255 * (n(x, y, 7, 7, 904) * 0.55 + n(x, y, 17, 17, 905) * 0.3 + n(x, y, 41, 41, 906) * 0.15);
      data[o + 2] = 255 * (n(x, y, 29, 3, 907) * 0.7 + n(x, y, 53, 7, 908) * 0.3);
      data[o + 3] = 255;
    }
  }
  return data;
}
