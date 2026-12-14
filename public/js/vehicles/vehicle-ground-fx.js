// Tank-grade surface-aware wheeled ground FX for Jeep, AT Jeep, and 6x6 Rocket
// Artillery (mirrors tank-ground-fx.js). Stamps terrain-fitted tyre imprints
// into the shared DecalLayer with terrain-edit invalidation, kicks up surface-
// tinted dust roostertails & mud clods amplified by speed/steering slip, and
// splashes through water fords. Zero per-frame GC allocations in the hot path.
import { Matrix4, Vector3 } from '../vendor/three.module.js';
import {
  DIRT, DRY_GRASS, FIELD_WHEAT, GRASS, GRAVEL, MC_CLAY, MC_GRAVEL, MC_WATER,
  MEADOW, MUD, PINE_NEEDLES, SAND, SCORCHED_EARTH, isSolidBlock,
} from '../../../shared/world/blocks.js';
import { PARTICLE_CAPACITY } from '../fx/presets.js';

const SOIL = new Set([GRASS, DIRT, MEADOW, DRY_GRASS, FIELD_WHEAT, SCORCHED_EARTH, PINE_NEEDLES]);
const LOOSE = new Set([GRAVEL, MC_GRAVEL, SAND]);
const PAVEMENT = Object.freeze({ alpha: 0.24, dust: 0.16, clods: 0 });
const EARTH = Object.freeze({ alpha: 0.48, dust: 0.78, clods: 0.34 });
const GRIT = Object.freeze({ alpha: 0.44, dust: 1.08, clods: 0.24 });
const WET = Object.freeze({ alpha: 0.56, dust: 0.16, clods: 0.88 });
const surface = id => (id === MUD || id === MC_CLAY ? WET : SOIL.has(id) ? EARTH : LOOSE.has(id) ? GRIT : PAVEMENT);
const FLAT = Object.freeze({ x: 0, y: 1, z: 0 });
const column = (x, z) => `${x},${z}`;

export class WheeledGroundFx {
  constructor({ decals, particles, getBlock, ground, tint, stampStep = 0.42 }) {
    this.decals = decals;
    this.particles = particles;
    this.getBlock = getBlock;
    this.ground = ground;
    this.tint = tint;
    this.stampStep = stampStep;
    this.low = particles?.capacity <= PARTICLE_CAPACITY.low;
    this.columns = new Map();
    this._at = new Vector3();
    this._out = new Vector3();
    this._matrix = new Matrix4();
    this._tint = [0, 0, 0];
    this._darkTint = [0, 0, 0];
    this._pos = [0, 0, 0];
    this._dir = [0, 0, 0];
  }

  update(item, state, camera, status, step) {
    const { row, root, model } = item;
    const distance = camera?.position ? root.position.distanceTo(camera.position) : 0;
    const range = this.low ? 68 : 126;
    const grounded = row.grounded !== false;
    if (!grounded || item.pendingDestruction || distance >= range || Math.hypot(root.position.x - row.x, root.position.z - row.z) > 4) {
      state.wheelTracks = null;
      return 0;
    }
    const anchors = model.emitters?.tracks;
    if (!anchors?.length) return 0;
    const speed = Number.isFinite(row.speed) ? row.speed : 0;
    const absSpeed = Math.abs(speed);
    const steer = Number.isFinite(row.visualSteer) ? Math.abs(row.visualSteer) : 0;
    const heavy = item.kind === 'artillery';
    const tyreWidth = heavy ? 0.44 : 0.30;
    const slip = Math.min(1, steer * absSpeed / 7.5);
    const strength = Math.min(1, 2 * (1 - distance / range));
    const pitch = this.stampStep;
    const tracks = state.wheelTracks ??= new Array(anchors.length).fill(null);
    let stamps = 0;

    for (let i = 0; i < anchors.length; i++) {
      const anchor = anchors[i];
      if (!anchor || absSpeed <= 0.05) { tracks[i] = null; continue; }
      const at = anchor.getWorldPosition(this._at);
      const track = tracks[i];
      if (!track) {
        tracks[i] = { x: at.x, y: at.y, z: at.z, dust: 0, clods: 0, water: 0 };
        continue;
      }
      const dx = at.x - track.x, dz = at.z - track.z, length = Math.hypot(dx, dz);
      if (length < pitch) continue;
      if (length > 5 || Math.abs(at.y - track.y) > 1.5) {
        track.x = at.x; track.y = at.y; track.z = at.z;
        continue;
      }
      const sx = dx * pitch / length, sy = (at.y - track.y) * pitch / length, sz = dz * pitch / length;
      const side = (i % 2 === 0 ? -1 : 1);
      const out = this._out.set(side, 0, 0).applyQuaternion(root.quaternion);
      const power = Math.min(1, absSpeed / (heavy ? 12 : 16) + slip * 0.55);
      const density = pitch * strength * (this.low ? 0.5 : 1) * (heavy ? 1.25 : 1) * (0.28 + power * 0.85 + slip * 0.95);
      for (let n = Math.floor(length / pitch); n > 0; n--) {
        const x = track.x + sx * 0.5, y = track.y + sy * 0.5, z = track.z + sz * 0.5;
        track.x += sx; track.y += sy; track.z += sz;
        const below = this.ground(x, y + 0.6, z, 2);
        if (!below || Math.abs(below.y - y) > (below.fluid ? 1.6 : 0.6)) continue;
        const dirX = out.x * (0.35 + slip * 0.55) - dx / length, dirZ = out.z * (0.35 + slip * 0.55) - dz / length;
        if (below.fluid) {
          if (below.block === MC_WATER) this._splash(track, x, below.y, z, dirX, dirZ, power, density);
          continue;
        }
        const profile = surface(below.block), color = this.tint(below.block);
        if (this._stamp(x, z, sx, sz, tyreWidth, below, profile, color, strength)) stamps++;
        this._scatter(track, x, below.y, z, dirX, dirZ, power, density, color, profile, heavy);
      }
    }

    // Extra roostertail dust from high-speed wheels / heavy 6x6 bogie anchors.
    if (absSpeed > 2.2 && model.emitters?.dust?.length) {
      const rate = (absSpeed - 2.2) * (heavy ? 3.0 : 2.1) * (1 + slip * 0.7) * strength * (this.low ? 0.5 : 1);
      state.carry.dust = (state.carry.dust || 0) + rate * step;
      const count = Math.floor(state.carry.dust);
      state.carry.dust -= count;
      const dustAnchors = model.emitters.dust;
      const baseIndex = Math.floor((state.wheelClock = (state.wheelClock || 0) + step * 9));
      for (let i = 0; i < count; i++) {
        const anchor = dustAnchors[(i + baseIndex) % dustAnchors.length];
        if (!anchor) break;
        const at = anchor.getWorldPosition(this._at);
        const below = this.ground(at.x, at.y + 0.5, at.z, 2);
        if (!below || Math.abs(below.y - at.y) > (below.fluid ? 1.6 : 0.65)) continue;
        if (below.fluid) {
          if (below.block === MC_WATER) {
            this._pos[0] = at.x; this._pos[1] = below.y + 0.08; this._pos[2] = at.z;
            this._dir[0] = 0; this._dir[1] = 1.1; this._dir[2] = 0;
            this.particles?.emit('water', this._pos, { count: 1, dir: this._dir, speed: 0.7 + absSpeed * 0.08, scale: 0.65 + absSpeed * 0.03, ground: below.y - 0.08 });
          }
          continue;
        }
        const color = this.tint(below.block);
        const profile = surface(below.block);
        if (profile.dust < 0.25 && slip < 0.35 && (i & 1)) continue;
        this._pos[0] = at.x; this._pos[1] = below.y + 0.12; this._pos[2] = at.z;
        this._dir[0] = 0; this._dir[1] = 0.85; this._dir[2] = 0;
        this.particles?.emit('dust', this._pos, {
          count: 1, dir: this._dir, speed: 0.55 + absSpeed * 0.065,
          scale: (heavy ? 1.05 : 0.78) + absSpeed * 0.05, alpha: 0.68, spread: 0.9,
          color0: color, color1: color, ground: below.y,
        });
      }
    }
    return stamps;
  }

  _stamp(x, z, sx, sz, width, below, profile, color, strength) {
    const y = below.y;
    const normal = below.field?.normalAt(x, z) ?? FLAT;
    if (normal.y < 0.6) return false;
    const gx = -normal.x / normal.y, gz = -normal.z / normal.y;
    const len = Math.hypot(sx, sz);
    if (len < 1e-5) return false;
    const scale = width / len, rx = sz * scale, rz = -sx * scale;
    const ex = (Math.abs(rx) + Math.abs(sx)) * 0.5, ez = (Math.abs(rz) + Math.abs(sz)) * 0.5;
    const support = [];
    for (const dx of [-ex, ex]) for (const dz of [-ez, ez]) {
      const px = x + dx, pz = z + dz, cx = Math.floor(px), cz = Math.floor(pz);
      const expected = y + gx * dx + gz * dz;
      const hit = this.ground(px, expected + 0.4, pz, 2);
      if (!hit || hit.fluid || !isSolidBlock(hit.block) || Math.abs(hit.y - expected) > 0.1) return false;
      const cy = hit.field ? hit.field.topY(cx, cz) : hit.y - 1;
      if (this.getBlock.shapeAt?.(cx, cy, cz)) return false;
      const key = column(cx, cz);
      if (!support.some(cell => cell.key === key)) support.push({ key, y: cy });
    }
    this._matrix.set(
      rx, 0, sx * 1.06, x,
      rx * gx + rz * gz, 1, sx * 1.06 * gx + sz * 1.06 * gz, y + (below.field ? 0.032 : 0.022),
      rz, 0, sz * 1.06, z,
      0, 0, 0, 1,
    );
    this._tint[0] = color[0] * 0.34; this._tint[1] = color[1] * 0.34; this._tint[2] = color[2] * 0.34;
    // Leave trackLife = 0 so DecalLayer draws the tyre tread shader (vTrack == 0) with 30 s fade.
    const slot = this.decals.add(this._matrix, this._tint, profile.alpha * strength, { support });
    for (const { key } of support) {
      let slots = this.columns.get(key);
      if (!slots) this.columns.set(key, slots = new Set());
      slots.add(slot);
    }
    return true;
  }

  _splash(track, x, y, z, dx, dz, power, density) {
    track.water += density * 2.2;
    const count = Math.floor(track.water);
    if (!count) return;
    track.water -= count;
    for (let i = 0; i < 3 && this.getBlock(Math.floor(x), y, Math.floor(z)) === MC_WATER; i++) y++;
    this._pos[0] = x; this._pos[1] = y + 0.08; this._pos[2] = z;
    this._dir[0] = dx; this._dir[1] = 1.2; this._dir[2] = dz;
    this.particles?.emit('water', this._pos, {
      count, dir: this._dir, speed: 0.65 + power * 0.75,
      scale: 0.5 + power * 0.48, spread: 0.55, life: 0.65, ground: y - 0.08,
    });
  }

  _scatter(track, x, y, z, dx, dz, power, density, color, profile, heavy) {
    track.dust += density * profile.dust * 0.65;
    track.clods += density * profile.clods;
    if (track.dust >= 1) {
      const count = Math.floor(track.dust);
      track.dust -= count;
      this._pos[0] = x; this._pos[1] = y + 0.14; this._pos[2] = z;
      this._dir[0] = dx; this._dir[1] = 0.62; this._dir[2] = dz;
      this.particles?.emit('dust', this._pos, {
        count, dir: this._dir, speed: 0.5 + power * 1.1,
        scale: (heavy ? 0.72 : 0.52) + power * 0.52, alpha: 0.75, jitter: 0.1,
        spread: 0.65, life: 0.75, color0: color, color1: color, ground: y,
      });
    }
    if (track.clods >= 1) {
      const count = Math.floor(track.clods);
      track.clods -= count;
      this._pos[0] = x; this._pos[1] = y + 0.1; this._pos[2] = z;
      this._dir[0] = dx; this._dir[1] = 0.95; this._dir[2] = dz;
      this._darkTint[0] = color[0] * 0.52; this._darkTint[1] = color[1] * 0.52; this._darkTint[2] = color[2] * 0.52;
      this.particles?.emit('debris', this._pos, {
        count, dir: this._dir, speed: 0.35 + power * 0.42,
        scale: (heavy ? 0.42 : 0.32) + power * 0.25, spread: 0.5, life: 0.42,
        color0: this._darkTint, ground: y,
      });
    }
  }

  release(slot, meta) {
    if (!meta?.support) return;
    for (const { key } of meta.support) {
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
      const cell = this.decals.slots[slot]?.support?.find(c => c.key === key);
      if (cell && (y === cell.y || y === cell.y + 1)) this.decals.kill(slot);
    }
  }

  dispose() {
    this.columns.clear();
    this.particles = this.decals = null;
  }
}
