// The falling mesh follows the server's rigid transform. Dust and fragments
// are short lived instances in the match's existing ParticleField / ImpactFX
// pools. They don't own terrain, timers, geometry or a separate render pass.
import { Color } from '../vendor/three.module.js';
import { STRUCTURE_CLASS, isSolidBlock, MC_WATER } from '../../../shared/world/blocks.js';
import { liftToGround } from '../../../shared/world/ground-field.js';
import { shapeTopAt } from '../../../shared/world/voxel-shapes.js';
import { BLOCK_TINTS, blockSoundFor, debrisTint } from '../weapons/impacts.js';

const linearCache = new Map();
/** Linear RGB of a block's debris tint, cached per id. */
export function blockTintLinear(type) {
  let rgb = linearCache.get(type);
  if (!rgb) {
    const color = new Color().setHex(BLOCK_TINTS[type] ?? 0x999999);
    rgb = Object.freeze([color.r, color.g, color.b]);
    linearCache.set(type, rgb);
  }
  return rgb;
}

// A splinter is long and narrow, a piece of cladding is flat, glass
// scatters into thin shards. The same geometry pool also handles masonry.
const MATERIAL = {
  stone:   { size: 4.7, stretch: [1.32, 0.94, 1], gravity: 23, dust: 1,    drift: 1 },
  wood:    { size: 3.5, stretch: [2.65, 0.52, 0.64], gravity: 17, dust: 0.72, drift: 1.15 },
  metal:   { size: 3.7, stretch: [1.96, 0.32, 1.1], gravity: 23, dust: 0.42, drift: 0.82 },
  glass:   { size: 2.3, stretch: [1.4, 1, 0.78], gravity: 19, dust: 0.12, drift: 1.35 },
  foliage: { size: 2.5, stretch: [1.36, 0.18, 1.1], gravity: 6, dust: 0.14, drift: 0.66 },
};
const materialOf = id => STRUCTURE_CLASS[id] === 'foliage' ? 'foliage' : blockSoundFor(id);
const NX = [1, -1, 0, 0], NZ = [0, 0, 1, -1];
const TAU = Math.PI * 2;
const WAVE_DELAY = 96;
const MAX_WAVES = 24;

/**
 * Keep the underside for ground contacts and encode each exposed side
 * of a bottom cell in a single index for the dust skirt. The low
 * two bits of a flat [x,y,z,type] offset are free to store the face.
 * Run while the chunk's temporary neighbourhood is still available.
 */
export function collapseFootprint(cells, index, local, sx, sz) {
  const rim = [], bottom = [];
  for (let i = 0; i < index.length; i++) {
    const k = index[i], c = 4 * i;
    if (local.has(k - sx * sz)) continue;
    bottom.push(c);
    if (cells[c] === sx - 1 || !local.has(k + 1)) rim.push(c);
    if (!cells[c] || !local.has(k - 1)) rim.push(c + 1);
    if (cells[c + 2] === sz - 1 || !local.has(k + sx)) rim.push(c + 2);
    if (!cells[c + 2] || !local.has(k - sx)) rim.push(c + 3);
  }
  return { rim, bottom };
}

/** Cluster adjacent bottom faces into patches for the existing character
 * contact-shadow batch. Preserve the width of a thin wall, skip empty
 * tiles, and keep overhangs at separate heights. Build once per mesh. */
export function collapsePatches({ cells, bottom, min }, sx, sz) {
  const tiles = new Map();
  for (const c of bottom) {
    const x = cells[c], y = cells[c + 1], z = cells[c + 2];
    const key = Math.floor((x - min[0]) / 3) + sx * (Math.floor((z - min[2]) / 3) + sz * y);
    const tile = tiles.get(key);
    if (!tile) tiles.set(key, { x0: x, x1: x, y, z0: z, z1: z, n: 1 });
    else {
      tile.x0 = Math.min(tile.x0, x); tile.x1 = Math.max(tile.x1, x);
      tile.z0 = Math.min(tile.z0, z); tile.z1 = Math.max(tile.z1, z);
      tile.n++;
    }
  }
  const patches = [];
  for (const { x0, x1, y, z0, z1, n } of tiles.values()) {
    const width = x1 - x0 + 1, depth = z1 - z0 + 1;
    patches.push(x0 + width / 2, y, z0 + depth / 2, width * 0.83, 0.34 * n / (width * depth), depth / width);
  }
  return patches;
}

export class StructureSpray {
  constructor(field, chips, getBlock) {
    this.field = field;
    this.chips = chips;
    this.getBlock = getBlock;
    this.pos = [0, 0, 0];
    this.dir = [0, 0, 0];
    this.velocity = [0, 0, 0];
    this.tint = [0, 0, 0];
    this.dust = { dir: this.dir, color: this.tint, velocity: this.velocity, near: true,
      jitter: 0, ground: 0, spread: 0, count: 1, scale: 1, speed: 1, life: 1, alpha: 1 };
    this.fragment = { random: () => this.random(), velocity: this.velocity, debris: true, stretch: null,
      speed: 1.5, size: 1, life: 1.7, spread: 0.24, gravity: 22, thin: false, self: 0.12 };
    this.waves = [];
    this.clear();
  }

  clear() {
    this.waves.length = 0;
    this.clock = -Infinity;
    this.bits = this.puffs = 0;
    this.seed = 0;
  }

  // Reset the random stream per event/phase. A skipped trail frame or a
  // second collapsing building cannot change which way a splinter flies.
  random() {
    let n = this.seed = (this.seed + 0x6d2b79f5) | 0;
    n = Math.imul(n ^ (n >>> 15), n | 1);
    n ^= n + Math.imul(n ^ (n >>> 7), n | 61);
    return ((n ^ (n >>> 14)) >>> 0) / 4294967296;
  }

  /** Keep simultaneous collapses from wiping out the rest of the effects. */
  update(clock, share) {
    const elapsed = Math.max(0, clock - this.clock);
    this.clock = clock;
    this.bits = Math.min(140 * share, this.bits + share * elapsed * 0.18);
    this.puffs = Math.min(360 * share, this.puffs + share * elapsed * 0.7);
    for (let i = 0; i < this.waves.length; i++) {
      const wave = this.waves[i];
      if (clock < wave.at) continue;
      if (clock - wave.at < 280) this.billow(wave);
      this.waves.splice(i--, 1);
    }
  }

  // Light dust hangs above darker loose material. Blend with warm mineral
  // dust in linear colour space, preserving wood, brick and steel undertones.
  shade(type, light, surface = 0) {
    const rgb = blockTintLinear(type);
    const bed = surface ? blockTintLinear(surface) : rgb;
    this.tint[0] = (rgb[0] * 0.32 + bed[0] * 0.24 + 0.18) * light;
    this.tint[1] = (rgb[1] * 0.32 + bed[1] * 0.24 + 0.14) * light;
    this.tint[2] = (rgb[2] * 0.32 + bed[2] * 0.24 + 0.10) * light;
  }

  puff(kind, count, size, alpha, speed, life) {
    count = Math.min(count, Math.floor(this.puffs));
    if (!this.field || count < 1 || alpha < 0.04) return;
    this.puffs -= count;
    const d = this.dust;
    d.count = count; d.scale = size; d.alpha = alpha; d.speed = speed; d.life = life;
    this.field.emit(kind, this.pos, d);
  }

  warning(creak, beat) {
    if (!this.field || this.puffs < 1) return;
    this.seed = creak.seed ^ Math.imul(beat, 0x7f4a7c15);
    const b = creak.bottoms, i = Math.floor(this.random() * b.length / 4) * 4;
    const d = this.dust, v = this.velocity, dir = this.dir;
    this.pos[0] = b[i] + this.random() * 0.9 - 0.45;
    this.pos[1] = b[i + 1] - 0.05;
    this.pos[2] = b[i + 2] + this.random() * 0.9 - 0.45;
    d.ground = 0; d.jitter = 0.11; d.spread = 0.78;
    dir[0] = dir[2] = v[0] = v[2] = 0; dir[1] = -1; v[1] = -0.75;
    const type = b[i + 3], material = materialOf(type);
    this.shade(type, 1.34);
    this.puff('grit', 2, 1.28, 1, 1.6, 0.86);
    if (beat % 2 === 0) this.puff('debris', 1, 0.56, 1, 0.22, 0.5);
    if (beat % 3 === 0) this.puff('smoke', 1, 0.57, 0.78 * MATERIAL[material].dust, 0.3, 0.25);
  }

  crumble(cells, count, seed) {
    if (!this.field || this.puffs < 1) return;
    this.seed = seed;
    const d = this.dust, v = this.velocity, dir = this.dir;
    d.ground = 0; d.jitter = 0.3; d.spread = 1.6;
    v[0] = v[2] = 0; v[1] = -0.5;
    for (let i = 0; i < count; i++) {
      const c = Math.floor((i + this.random()) * (cells.length / 4) / count) * 4;
      this.pos[0] = cells[c] + 0.5; this.pos[1] = cells[c + 1] + 0.3; this.pos[2] = cells[c + 2] + 0.5;
      const type = cells[c + 3], material = materialOf(type);
      this.shade(type, 1.06);
      dir[0] = this.random() - 0.5; dir[1] = 0.12; dir[2] = this.random() - 0.5;
      this.puff('dust', 2, 1.26, 1.22 * MATERIAL[material].dust, 1.1, 0.55);
      this.puff('smoke', 1, 0.97, 0.92 * MATERIAL[material].dust, 0.96, 0.39);
      this.puff('grit', 2, 1.42, 0.92, 1, 1);
    }
  }

  // The actual moving edge sheds streaks. Sampling the pivot on a wide roof
  // would leave a single vertical column of dots down its centre.
  trail(chunk, m, beat, share) {
    const { cells, rim } = chunk;
    if (!this.field || !rim.length || this.puffs < 1) return;
    this.seed = chunk.seed ^ Math.imul(beat, 0x7f4a7c15);
    const scale = Math.min(1, Math.sqrt(chunk.n) / 10);
    const count = Math.max(1, Math.round((1 + 4 * scale) * share));
    const d = this.dust, v = this.velocity, pos = this.pos, dir = this.dir;
    d.ground = chunk.floor; d.jitter = 0.22; d.spread = 0.9;
    const k = Math.min(1, beat * 0.12);
    for (let i = 0; i < count; i++) {
      // During a tip the outer face, not just the stationary foot, sheds grit.
      const edge = chunk.event.hinge ? 4 * Math.floor((i + this.random()) * cells.length / (4 * count)) + (i & 3)
        : rim[Math.floor((i + this.random()) * rim.length / count)];
      const c = edge & ~3, face = edge & 3, type = cells[c + 3];
      const x = cells[c] + 0.5 + 0.51 * NX[face], y = cells[c + 1] + 0.8, z = cells[c + 2] + 0.5 + 0.51 * NZ[face];
      pos[0] = m[0] * x + m[1] * y + m[2] * z + m[3];
      pos[1] = m[4] * x + m[5] * y + m[6] * z + m[7];
      pos[2] = m[8] * x + m[9] * y + m[10] * z + m[11];
      dir[0] = m[0] * NX[face] + m[2] * NZ[face]; dir[1] = 0.2; dir[2] = m[8] * NX[face] + m[10] * NZ[face];
      v[0] = v[2] = 0; v[1] = -1.6 * k;
      this.shade(type, 0.9 + this.random() * 0.4);
      const alpha = MATERIAL[materialOf(type)].dust;
      this.puff('dust', 1, 0.64 + 0.74 * scale, 0.84 * alpha, 0.6, 0.49);
      if (i === 0) this.puff('smoke', 1, 0.6 + 0.46 * scale, 0.56 * alpha, 0.52, 0.35);
      if (this.random() < 0.34) this.puff('debris', 1, 0.74, 0.9, 0.3, 0.5);
    }
  }

  /** Throw solid fragments from the actual cells. ImpactFX handles their
   * bounce, wall contacts, sliding, settling and deallocation. */
  fracture(cells, count, seed, m = null, floor = 0, speed = 0) {
    if (!this.chips || this.bits < 1) return;
    this.seed = seed;
    const v = this.velocity, opt = this.fragment;
    const power = m ? Math.min(1.48, speed / 11) : 0.36;
    count = Math.min(count, Math.floor(this.bits));
    this.bits -= count;
    for (let i = 0; i < count; i++) {
      const c = Math.floor((i + this.random()) * (cells.length / 4) / count) * 4;
      const x = cells[c] + 0.5, y = cells[c + 1] + 0.5, z = cells[c + 2] + 0.5, type = cells[c + 3];
      const material = materialOf(type), style = MATERIAL[material];
      const angle = this.random() * TAU, impulse = (0.32 + this.random() * 0.68) * power;
      const drift = (0.8 + impulse * 4.6) * style.drift;
      v[0] = Math.sin(angle) * drift; v[1] = m ? 0.45 + impulse * 4.1 : -0.75; v[2] = Math.cos(angle) * drift;
      // Only the larger pieces get swept sub-voxel contacts, secondary
      // puffs and resting shadows. Smaller chips use the cheap bounce.
      const large = i % 5 === 0;
      opt.fragment = large ? this.chips.breaks?.fragment(type, true) : null;
      opt.stretch = opt.fragment?.mat.stretch ?? style.stretch;
      opt.size = style.size * (large ? 1.08 : 0.84);
      opt.life = large ? 2.45 : 1.5;
      opt.thin = material === 'glass' && !opt.fragment;
      opt.self = material === 'glass' ? 0.35 : 0.1;
      opt.gravity = style.gravity;
      const tint = this.chips.tintAt?.(type, 0, cells[c], cells[c + 1], cells[c + 2]) ?? debrisTint(type);
      // The visual rotation can take a corner through the ground at impact.
      const px = m ? m[0] * x + m[1] * y + m[2] * z + m[3] : x;
      const pz = m ? m[8] * x + m[9] * y + m[10] * z + m[11] : z;
      const base = m && large ? liftToGround(this.getBlock, px, pz, this.surface(px, floor, pz) ?? floor) : floor;
      const py = m ? Math.max(base + (large ? 0.49 : 0.31), m[4] * x + m[5] * y + m[6] * z + m[7]) : y;
      if (large && i < 16 && this.chips.breaks?.rigid?.available) this.chips.breaks.scatter(Math.floor(px), Math.floor(py), Math.floor(pz), type,
        [0, 1, 0], null, 4);
      this.chips.spawnParticles(px, py, pz, 1, tint, opt);
    }
  }

  // Sample the contact footprint used by the server, accounting for
  // newly settled rubble, holes and shaped steps.
  surface(x, y, z) {
    const ix = Math.floor(x), iz = Math.floor(z);
    for (let h = Math.floor(y + 0.01); h >= y - 1.26; h--) {
      const id = this.getBlock(ix, h, iz);
      if (id === MC_WATER) return h + 1;
      if (!id || !isSolidBlock(id)) continue;
      const shape = this.getBlock.shapeAt?.(ix, h, iz);
      if (!shape) return h + 1;
      const height = shapeTopAt(shape, x - ix, z - iz);
      if (height) return h + height;
    }
    return null;
  }

  impact(land, ground, dust, bits) {
    if (!this.field || this.puffs < 1) return;
    const { chunk, speed, at } = land;
    const { cells, rim, bottom } = chunk ?? {};
    const hard = Math.min(1.4, speed / 10);
    const scale = Math.min(1, Math.sqrt(land.n) / 11);
    const jets = Math.min(rim?.length || 4, Math.max(2, Math.floor(dust / 4)));
    const inside = bottom?.length > 9 ? Math.min(Math.floor(bottom.length / 9), Math.floor(jets / 4)) : 0;
    const pivot = chunk?.event.p;
    // The landing packet reports a continuous pivot. The server rounds
    // the horizontal displacement once for all terrain contacts.
    const dx = pivot ? Math.round(land.x - pivot[0]) : 0;
    const dz = pivot ? Math.round(land.z - pivot[2]) : 0;
    this.seed = (chunk?.seed ?? at) ^ 0x59d32e7;
    const d = this.dust, pos = this.pos, v = this.velocity, dir = this.dir;
    const wave = { at: at + WAVE_DELAY, contacts: [], scale, hard };
    let hit = false;
    for (let i = 0; i < jets + inside; i++) {
      let x = land.x, z = land.z, y = ground, type = 0;
      const core = i >= jets;
      const angle = TAU * (i + 0.5) / jets;
      let nx = Math.cos(angle), nz = Math.sin(angle);
      if (rim?.length) {
        const edge = core ? bottom[Math.floor((i - jets + this.random()) * bottom.length / inside)]
          : rim[Math.floor((i + this.random()) * rim.length / jets)];
        if (!core) { nx = NX[edge & 3]; nz = NZ[edge & 3]; }
        let c = edge & ~3;
        x = cells[c] + 0.5 + dx + (core ? 0 : nx * 0.42);
        z = cells[c + 2] + 0.5 + dz + (core ? 0 : nz * 0.42);
        y = this.surface(x, land.y + cells[c + 1] - pivot[1], z);
        // A span may catch on a single pillar while both ends hang in
        // the air. Find the actual support instead of spraying the void.
        if (y === null && !hit && i === jets + inside - 1) {
          for (const k of bottom) {
            x = cells[k] + 0.5 + dx;
            z = cells[k + 2] + 0.5 + dz;
            y = this.surface(x, land.y + cells[k + 1] - pivot[1], z);
            if (y !== null) { c = k; break; }
          }
        }
        if (y === null) continue;
        type = cells[c + 3];
      }
      hit = true;
      const surface = this.getBlock(Math.floor(x), Math.floor(y - 0.01), Math.floor(z));
      y = liftToGround(this.getBlock, x, z, y);
      pos[0] = x; pos[1] = y + 0.2; pos[2] = z;
      d.ground = y; d.jitter = 0.33; d.spread = 0.52;
      dir[0] = nx; dir[1] = core ? 1.24 : 0.25; dir[2] = nz;
      const push = (core ? 0.42 : 1.1 + hard * 1.7) * (0.65 + this.random() * 0.48);
      v[0] = nx * push; v[1] = core ? 0.82 : 0.34; v[2] = nz * push;
      const material = materialOf(type);
      const amount = MATERIAL[material].dust;
      if (surface === MC_WATER) {
        dir[1] = 1.25;
        d.color = null;
        this.puff('water', 4, 1.5, 1, 1.7, 0.78);
        d.color = this.tint;
      } else {
        this.shade(type, 0.94, surface);
        this.puff('dust', 2, 1.45 + scale, amount * 1.35, 1.22, 0.57);
        this.shade(type, 0.55, surface);
        this.puff('smoke', 1, 1.12 + scale * 0.85, amount * 1.12, 0.48, 0.38);
        if (material === 'metal' && hard > 0.8 && i % 2 === 0) {
          d.color = null;
          this.puff('spark', 2, 1.1, 0.75, 0.88, 0.7);
          d.color = this.tint;
        }
        if (!core && amount > 0.2) wave.contacts.push(x, y, z, nx, nz, type, surface);
      }
      if (i < bits) {
        dir[1] = 0.86; d.spread = 0.92;
        this.shade(type, 0.62);
        this.puff('debris', 1, 1 + scale * 0.45, 1, 0.5 + 0.34 * hard, 0.8);
      }
    }
    if (wave.contacts.length && this.waves.length < MAX_WAVES && this.clock < wave.at + 280) this.waves.push(wave);
  }

  /** Secondary roll follows the fast horizontal skirt, then disperses. */
  billow({ contacts, hard, scale }) {
    const d = this.dust, pos = this.pos, dir = this.dir, v = this.velocity;
    d.spread = 0.65; d.jitter = 0.41;
    for (let i = 0; i < contacts.length; i += 7) {
      const nx = contacts[i + 3], nz = contacts[i + 4], type = contacts[i + 5];
      const amount = MATERIAL[materialOf(type)].dust;
      pos[0] = contacts[i] + nx * 0.16; pos[1] = contacts[i + 1] + 0.37; pos[2] = contacts[i + 2] + nz * 0.16;
      d.ground = contacts[i + 1];
      dir[0] = nx; dir[1] = 1.32; dir[2] = nz;
      v[0] = nx * hard * 0.4; v[1] = 0.42 + hard * 0.18; v[2] = nz * hard * 0.4;
      this.shade(type, 1.08 + 0.18 * Math.sin(i), contacts[i + 6]);
      this.puff('smoke', 1, 1.3 + scale, 0.84 * amount, 0.63, 0.46);
      this.puff('dust', 1, 1.44 + scale, 0.92 * amount, 0.8, 0.68);
    }
  }
}
