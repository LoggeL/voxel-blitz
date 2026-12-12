// The posed tank leaves one imprint per cleat, measured along each belt's
// path in world space. Marks and loose material use the shared GPU pools.
import { Matrix4, Vector3 } from '../vendor/three.module.js';
import {
  DIRT, DRY_GRASS, FIELD_WHEAT, GRASS, GRAVEL, MC_CLAY, MC_GRAVEL, MC_WATER,
  MEADOW, MUD, PINE_NEEDLES, SAND, SCORCHED_EARTH, isSolidBlock,
} from '../../../shared/world/blocks.js';
import { PARTICLE_CAPACITY } from '../fx/presets.js';

const SOIL = new Set([GRASS, DIRT, MEADOW, DRY_GRASS, FIELD_WHEAT, SCORCHED_EARTH, PINE_NEEDLES]);
const LOOSE = new Set([GRAVEL, MC_GRAVEL, SAND]);
const PAVEMENT = { seconds: 8, alpha: 0.32, dust: 0.18, clods: 0 };
const EARTH = { seconds: 22, alpha: 0.70, dust: 0.76, clods: 0.40 };
const GRIT = { seconds: 17, alpha: 0.64, dust: 1.12, clods: 0.28 };
const WET = { seconds: 26, alpha: 0.75, dust: 0.14, clods: 0.96 };
const surface = id => id === MUD || id === MC_CLAY ? WET : SOIL.has(id) ? EARTH : LOOSE.has(id) ? GRIT : PAVEMENT;
const WIDTH = 0.64;
const FLAT = { x: 0, y: 1, z: 0 };
const column = (x, z) => `${x},${z}`;

export class TankGroundFx {
  constructor({ decals, particles, getBlock, ground, tint }) {
    this.decals = decals;
    this.particles = particles;
    this.getBlock = getBlock;
    this.ground = ground;
    this.tint = tint;
    this.low = particles?.capacity <= PARTICLE_CAPACITY.low;
    this.columns = new Map();
    this.at = new Vector3();
    this.out = new Vector3();
    this.matrix = new Matrix4();
  }

  update(item, state, camera, status) {
    const { row, root, model } = item;
    const distance = camera?.position ? root.position.distanceTo(camera.position) : 0;
    const range = this.low ? 68 : 126;
    const grounded = row.grounded ?? (row.st == null || status.grounded);
    // A respawn or correction can put the authoritative row far ahead of
    // interpolation. Don't paint the line between the two positions.
    if (!grounded || item.pendingDestruction || distance >= range || Math.hypot(root.position.x - row.x, root.position.z - row.z) > 4) {
      state.belts = null;
      return 0;
    }
    // The wire row omits zeroes, including a stationary inside belt.
    const fallback = row.leftTrackSpeed != null || row.rightTrackSpeed != null ? 0 : row.speed ?? 0;
    const left = row.leftTrackSpeed ?? fallback;
    const right = row.rightTrackSpeed ?? fallback;
    const slip = Math.min(1, Math.abs(left - right) / 2.5);
    const strength = Math.min(1, 2 * (1 - distance / range));
    const pitch = model.trackPitch || 0.42;
    const belts = state.belts ??= [null, null];
    const emitters = model.emitters;
    let stamps = 0;
    for (let i = 0; i < 2; i++) {
      const speed = i ? right : left;
      // The visible trailing edge swaps ends when a belt reverses. A pivot
      // thus scuffs two opposing arcs rather than drawing across the hull.
      const reverse = speed < 0;
      const anchor = reverse ? model.trackFront?.[i] ?? emitters?.dust?.[i * 2] : emitters?.tracks?.[i];
      if (!anchor || !(Math.abs(speed) > 0.05)) { belts[i] = null; continue; }
      const at = anchor.getWorldPosition(this.at), belt = belts[i];
      if (!belt || belt.reverse !== reverse) {
        belts[i] = { x: at.x, y: at.y, z: at.z, reverse, dust: 0, clods: 0, water: 0 };
        continue;
      }
      const dx = at.x - belt.x, dz = at.z - belt.z, length = Math.hypot(dx, dz);
      if (length < pitch) continue;
      if (length > 5 || Math.abs(at.y - belt.y) > 1.5) { belts[i] = null; continue; }
      const sx = dx * pitch / length, sy = (at.y - belt.y) * pitch / length, sz = dz * pitch / length;
      const out = this.out.set(i ? 1 : -1, 0, 0).applyQuaternion(root.quaternion);
      const power = Math.min(1, Math.abs(speed) / 12 + slip * 0.65);
      const density = pitch * strength * (this.low ? 0.5 : 1) * (0.25 + power * 0.85 + slip * 0.9);
      for (let n = Math.floor(length / pitch); n > 0; n--) {
        const x = belt.x + sx / 2, y = belt.y + sy / 2, z = belt.z + sz / 2;
        belt.x += sx; belt.y += sy; belt.z += sz;
        const below = this.ground(x, y + 0.6, z, 2);
        if (!below || Math.abs(below.y - y) > (below.fluid ? 1.6 : 0.55)) continue;
        const dirX = out.x * 0.6 - dx / length, dirZ = out.z * 0.6 - dz / length;
        if (below.fluid) {
          if (below.block === MC_WATER) this._splash(belt, x, below.y, z, dirX, dirZ, power, density);
          continue;
        }
        const profile = surface(below.block), color = this.tint(below.block);
        if (!this._stamp(x, z, sx, sz, below, profile, color, strength)) continue;
        stamps++;
        this._scatter(belt, x, below.y, z, dirX, dirZ, power, density, color, profile);
      }
    }
    return stamps;
  }

  // Fit the unit XZ quad to the sampled terrain plane. Check the entire
  // footprint (at most four columns) so marks cannot bridge a step or hole.
  _stamp(x, z, sx, sz, below, profile, color, strength) {
    const y = below.y;
    const normal = below.field?.normalAt(x, z) ?? FLAT;
    if (normal.y < 0.6) return false;
    const gx = -normal.x / normal.y, gz = -normal.z / normal.y;
    const scale = WIDTH / Math.hypot(sx, sz), rx = sz * scale, rz = -sx * scale;
    const ex = (Math.abs(rx) + Math.abs(sx)) / 2, ez = (Math.abs(rz) + Math.abs(sz)) / 2;
    const support = [];
    for (const dx of [-ex, ex]) for (const dz of [-ez, ez]) {
      const px = x + dx, pz = z + dz, cx = Math.floor(px), cz = Math.floor(pz);
      const expected = y + gx * dx + gz * dz;
      const hit = this.ground(px, expected + 0.4, pz, 2);
      if (!hit || hit.fluid || !isSolidBlock(hit.block) || Math.abs(hit.y - expected) > 0.08) return false;
      const cy = hit.field ? hit.field.topY(cx, cz) : hit.y - 1;
      if (this.getBlock.shapeAt?.(cx, cy, cz)) return false;
      const key = column(cx, cz);
      if (!support.some(cell => cell.key === key)) support.push({ key, y: cy });
    }
    this.matrix.set(rx, 0, sx, x,
      rx * gx + rz * gz, 1, sx * gx + sz * gz, y + 0.018,
      rz, 0, sz, z, 0, 0, 0, 1);
    const slot = this.decals.add(this.matrix, color.map(c => c * 0.115), profile.alpha * strength,
      { support, trackLife: profile.seconds * (this.low ? 0.65 : 1) });
    for (const { key } of support) {
      let slots = this.columns.get(key);
      if (!slots) this.columns.set(key, slots = new Set());
      slots.add(slot);
    }
    return true;
  }

  _splash(belt, x, y, z, dx, dz, power, density) {
    belt.water += density * 2.4;
    const count = Math.floor(belt.water);
    if (!count) return;
    belt.water -= count;
    // The contact anchor can be under the water face in a deep ford.
    for (let i = 0; i < 3 && this.getBlock(Math.floor(x), y, Math.floor(z)) === MC_WATER; i++) y++;
    this.particles?.emit('water', [x, y + 0.08, z], { count, dir: [dx, 1.25, dz], speed: 0.6 + power * 0.66,
      scale: 0.55 + power * 0.5, spread: 0.55, life: 0.65, ground: y - 0.08 });
  }

  _scatter(belt, x, y, z, dx, dz, power, density, color, profile) {
    belt.dust += density * profile.dust;
    belt.clods += density * profile.clods;
    if (belt.dust >= 1) {
      const count = Math.floor(belt.dust);
      belt.dust -= count;
      this.particles?.emit('dust', [x, y + 0.17, z], { count, dir: [dx, 0.68, dz], speed: 0.55 + power,
        scale: 0.58 + power * 0.54, alpha: 0.8, jitter: 0.1, spread: 0.68, life: 0.78, color0: color, color1: color, ground: y });
    }
    if (belt.clods >= 1) {
      const count = Math.floor(belt.clods);
      belt.clods -= count;
      this.particles?.emit('debris', [x, y + 0.12, z], { count, dir: [dx, 1, dz], speed: 0.3 + power * 0.32,
        scale: 0.38 + power * 0.28, spread: 0.5, life: 0.39, color0: color.map(c => c * 0.52), ground: y });
    }
  }

  // Each registered slot stays in the index only until its pool slot is
  // replaced or removed. Ordinary frames never scan the decal pool for edits.
  release(slot, { support = [] }) {
    for (const { key } of support) {
      const slots = this.columns.get(key);
      slots?.delete(slot);
      if (!slots?.size) this.columns.delete(key);
    }
  }

  terrainChanged(x, y, z) {
    if (!this.columns.size) return;
    const key = column(x, z), slots = this.columns.get(key);
    if (!slots) return;
    for (const slot of slots) {
      const cell = this.decals.slots[slot].support.find(c => c.key === key);
      if (cell && (y === cell.y || y === cell.y + 1)) this.decals.kill(slot);
    }
  }

  dispose() {
    this.columns.clear();
    this.particles = this.decals = null;
  }
}
