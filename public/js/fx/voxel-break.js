// Local, render-only breakup of individual cells. Uses the impact pool, field
// and shadow batch already owned by the live scene or its replay.
import { fractureBurst } from './fracture-burst.js';
import { pickaxeDigMaterial } from '../audio/pickaxe.js';
import { DAMAGE_GRID, damageCells, damageStage, removedDamageCells } from '../engine/block-damage-geometry.js';
import { surfaceAbove } from '../engine/shape-mesh.js';
import { Color } from '../vendor/three.module.js';
import { FLUID_BLOCKS, STRUCTURE_CLASS } from '../../../shared/world/blocks.js';
import { solidFrom, isGlassMaterial } from '../../../shared/world/voxel-shapes.js';
import { solidPoint } from '../../../shared/world/ground-field.js';

export const CHIP_HALF = 0.045;
const FACES = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
const CHANGE_LIMIT = 512;
const LEVELS = {
  low:    { chips: 54,  count: 8,  plumes: 8,  shadows: 8,  range: 32, life: 2.4 },
  medium: { chips: 120, count: 14, plumes: 14, shadows: 20, range: 51, life: 3.8 },
  high:   { chips: 192, count: 19, plumes: 22, shadows: 32, range: 72, life: 5.2 },
  ultra:  { chips: 240, count: 19, plumes: 28, shadows: 40, range: 84, life: 5.2 },
};

// stretch is local X/Y/Z. The broad face (XZ) turns down as a piece settles.
const stone = { surface: 1, stretch: [1.35, 1.06, .94], bounce: .24, friction: .61, drag: .38, gravity: 17, dust: 1 };
const soil = { ...stone, stretch: [1.15, .94, 1], bounce: .09, friction: .4, dust: 1.12 };
const leaf = { surface: 1, stretch: [1.45, .16, 1], bounce: 0, friction: .25, drag: 2.6, gravity: 5, dust: 0 };
const materials = {
  stone, grass: soil, gravel: soil,
  sand: { ...soil, stretch: [.87, .78, .82], bounce: 0, dust: 1.36 },
  cloth: { ...leaf, gravity: 8, dust: .52 },
  wood: { ...stone, surface: 2, stretch: [2.52, .47, .52], bounce: .17, drag: .83, gravity: 14, dust: .67 },
  glass: { ...stone, surface: 3, stretch: [1.66, .16, .86], bounce: .33, friction: .82, drag: .58, dust: 0, self: .37 },
  metal: { ...stone, surface: 4, stretch: [1.56, .38, .92], bounce: .31, friction: .76, gravity: 19, dust: 0 },
};

function material(type) {
  if (STRUCTURE_CLASS[type] === 'foliage') return leaf;
  if (isGlassMaterial(type)) return materials.glass;
  return materials[pickaxeDigMaterial(type)] || stone;
}

function cellSeed(x, y, z, type) {
  return Math.imul(x, 73856093) ^ Math.imul(y, 19349663) ^ Math.imul(z, 83492791) ^ Math.imul(type, 2654435761);
}

function seeded(x, y, z, type) {
  let seed = cellSeed(x, y, z, type);
  return () => ((seed = Math.imul(seed, 1664525) + 1013904223 >>> 0) / 4294967296);
}

function distanceSq(camera, x, y, z) {
  const pos = camera?.position;
  return pos ? (pos.x - x) ** 2 + (pos.y - y) ** 2 + (pos.z - z) ** 2 : 0;
}

function materialAt(shape, x, y, z) {
  const { res, cells } = shape;
  return cells[Math.floor(x * res) + res * (Math.floor(y * res) + res * Math.floor(z * res))];
}

// Sample without replacement from the *newly* emptied volume. An old window
// or an unoccupied corner of a staircase must never turn into flying matter.
function sampleLoss(change, count, random) {
  const { before, shape, from } = change;
  const res = Math.max(before?.res || 1, shape?.res || 1);
  const picks = [];
  let total = 0;
  for (let i = 0; i < res ** 3; i++) {
    const x = (i % res + .5) / res, y = (Math.floor(i / res) % res + .5) / res, z = (Math.floor(i / (res * res)) + .5) / res;
    const type = before ? materialAt(before, x, y, z) : from;
    if (!type || (shape && materialAt(shape, x, y, z))) continue;
    const slot = total < count ? total : Math.floor(random() * (total + 1));
    if (slot < count) picks[slot] = [x, y, z, type];
    total++;
  }
  return picks;
}

export class VoxelBreakFx {
  constructor(impacts) {
    this.host = impacts;
    this.get = impacts.getBlockFn;
    this.changes = new Map();
    this.time = 0;
    this.color = new Color();
    this.attach(null);
  }

  attach(field, tier) {
    this.field = field;
    this.level = LEVELS[tier] || LEVELS.medium;
    this.chips = this.level.chips;
    this.plumes = this.level.plumes;
  }

  // Loaded only after a match actually starts. Keep ordinary GPU chips
  // available while Wasm initialises, or if the device disallows Wasm.
  enableFragments(tier) {
    return this.pending ??= import('./rigid-fragments.js').then(async mod => {
      await mod.initFragments();
      if (this.host._disposed) return;
      this.rigid = new mod.RigidFragments(this.host, tier);
      this.lostVolume = mod.lostVolume;
    }).catch(error => console.warn('Using lightweight terrain fragments', error));
  }

  scatter(x, y, z, from, normal, change = null, max = 14) {
    if (!this.rigid?.available || distanceSq(this.host.camera, x + .5, y + .5, z + .5) > 30 ** 2) return;
    const cut = this.lostVolume(change || { from });
    if (!cut) return;
    const { size, center, t } = cut;
    const mat = material(t);
    if (mat === leaf || mat === soil || mat === materials.sand || mat === materials.cloth) return;
    const kind = mat === materials.glass ? 'glass' : mat === materials.metal ? 'metal' : mat === materials.wood ? 'wood' : 'stone';
    const tint = this.host.tintAt(t, normal[1] > 0 ? 2 : 0, x, y, z);
    const seed = cellSeed(x, y, z, t);
    const cap = Math.max(2, Math.ceil(max * Math.cbrt(size[0] * size[1] * size[2])));
    this.rigid.release({ x: x + center[0], y: y + center[1], z: z + center[2] }, size, normal, kind, tint, seed, cap);
  }

  /** Shared by structure fragments that use the same material and contacts. */
  fragment(type, large = false) {
    return { mat: material(type), large, solid: this.host._solidAt };
  }

  update(dt) {
    this.time += dt;
    this.rigid?.tick(dt);
    this.chips = Math.min(this.level.chips, this.chips + dt * 1.5 * this.level.chips);
    this.plumes = Math.min(this.level.plumes, this.plumes + dt * 2.5 * this.level.plumes);
    if (!this.changes.size) return;
    for (const [key, change] of this.changes) {
      if (change.expires > this.time) break;
      this.changes.delete(key);
    }
  }

  // Terrain arrives ahead of the event clock. Interned shapes are immutable,
  // so retain only a bounded local set of pairs, never another world.
  cellChanged(x, y, z, from, before, to, shape) {
    const key = x + ',' + y + ',' + z;
    const prev = this.changes.get(key);
    if (prev) this.changes.delete(key);
    if (!from || (to && !shape) || before?.code === shape?.code) return;
    if (this.host?.camera?.position
      && distanceSq(this.host.camera, x + .5, y + .5, z + .5) > (this.level.range + 16) ** 2) return;
    if (this.changes.size >= CHANGE_LIMIT) this.changes.delete(this.changes.keys().next().value);
    this.changes.set(key, { from: prev?.from ?? from, before: prev ? prev.before : before, to, shape, expires: this.time + .75 });
  }

  _take(x, y, z, shape) {
    const key = x + ',' + y + ',' + z;
    const change = this.changes.get(key);
    this.changes.delete(key);
    return change?.shape?.code === shape?.code && change?.to === this.get(x, y, z) ? change : null;
  }

  // Mining a carved wall or a framed pane may leave most of the cell in
  // place. Consume this change once, even if a damage event follows it.
  shapedMine(ev) {
    const { x, y, z, from, progress } = ev;
    const change = this.changes.get(x + ',' + y + ',' + z);
    if (!change || change.to !== this.get(x, y, z) || change.shape?.code !== this.get.shapeAt?.(x, y, z)?.code) return false;
    if (change.shape) this.chip(ev);
    else if (progress >= 1) this.burst(x, y, z, from);
    else return false;
    return true;
  }

  // A soft expanding core carries powdered material. Glass and metal use
  // short cold glints or warm sparks instead. All effects share one budget.
  plume(type, tint, x, y, z, normal, size) {
    if (!this.field || this.plumes < 1 || distanceSq(this.host.camera, x, y, z) > this.level.range ** 2) return;
    const mat = material(type);
    if (this.rigid) {
      const family = mat === materials.glass ? 'glass' : mat === materials.metal ? 'metal'
        : mat === materials.wood ? 'wood' : 'stone';
      if (!mat.dust && family === 'stone') return;
      const col = this.color.setHex(tint);
      const color = [col.r * .79 + .29, col.g * .79 + .25, col.b * .79 + .22];
      const budget = Math.min(this.plumes, size < .7 ? 1 : this.level === LEVELS.low ? 3 : 7);
      this.plumes -= fractureBurst(this.field, family, [x, y, z], normal, size, budget, color);
      return;
    }
    const count = Math.min(Math.floor(this.plumes), size < .7 ? 1 : 3);
    const pos = [x, y, z];
    if (mat.dust) {
      const col = this.color.setHex(tint);
      const color = [col.r * .79 + .29, col.g * .79 + .25, col.b * .79 + .22];
      this.field.emit('smoke', pos, { count, dir: normal, color, spread: 1, speed: 1.35,
        scale: .73 * size * mat.dust, life: .18 + .16 * size, alpha: .83 * mat.dust,
        jitter: .24 * size, ground: -1e5, velocity: [normal[0] * .86, normal[1] * .72 - .42, normal[2] * .86] });
    } else if (mat === materials.glass || mat === materials.metal) {
      if (size < .7) return;
      const cool = mat === materials.glass;
      this.field.emit('spark', pos, { count, dir: normal, spread: 1.2, scale: cool ? .57 : .8,
        speed: cool ? .26 : .48, life: cool ? .48 : .76, jitter: .22,
        color: cool ? [1.8, 3.3, 5] : undefined });
    } else return;
    this.plumes -= count;
  }

  _openFaces(x, y, z) {
    return FACES.filter(([dx, dy, dz]) => !this.host._solidParticleAt(x + .5 + dx * .54, y + .5 + dy * .54, z + .5 + dz * .54));
  }

  burst(x, y, z, type) {
    const { level, host } = this;
    const d2 = distanceSq(host.camera, x + .5, y + .5, z + .5);
    if (this.chips < 1 || d2 > level.range ** 2 || !type || this.get(x, y, z)) return;
    const faces = this._openFaces(x, y, z);
    if (!faces.length) return;
    const near = d2 < 22 ** 2;
    const random = seeded(x, y, z, type);
    const change = this._take(x, y, z, null);
    // Knocking out the last sliver of a cell should leave fewer, smaller
    // pieces than tearing a whole section out of a solid wall.
    const fill = Math.sqrt(change?.before?.fill ?? 1);
    const count = Math.min(Math.floor(this.chips), Math.ceil(level.count * (near ? 1 : .4) * (.15 + .85 * fill)));
    const starts = change && sampleLoss(change, count, random);
    if (starts && !starts.length) return;
    const offset = Math.floor(random() * faces.length);
    // Prefer a thin wall's exposed axis. The side and grain are seeded,
    // independent of which player happens to be looking at the block.
    if (this.rigid?.available) {
      const axis = faces.find(f => faces.some(n => n[0] === -f[0] && n[1] === -f[1] && n[2] === -f[2]));
      this.scatter(x, y, z, type, axis || faces[offset], change);
    }
    for (let i = 0; i < count; i++) {
      const [dx, dy, dz] = faces[(i + offset) % faces.length];
      const start = starts && starts[i % starts.length];
      const id = start?.[3] || type;
      const mat = material(id);
      const large = i < Math.ceil(count * .2);
      const tint = host.tintAt(id, mat === soil && i % 3 ? 3 : dy > 0 ? 2 : 0, x, y, z);
      const sx = x + (start ? start[0] : .26 + random() * .48 + dx * .2);
      const sy = y + (start ? start[1] : .26 + random() * .48 + dy * .2);
      const sz = z + (start ? start[2] : .26 + random() * .48 + dz * .2);
      const push = (large ? 1.7 : 2.45) + random() * 1.85;
      host.spawnParticles(sx, sy, sz, 1, tint, {
        random, debris: true, stretch: mat.stretch, self: mat.self, gravity: mat.gravity,
        speed: large ? 1.85 : 3.25, size: (large ? 2.16 : 1.35) * (.55 + .45 * fill), life: near && large ? level.life : 1,
        velocity: [dx * push, dy * push + (dy < 0 ? -1 : .65), dz * push],
        fragment: { mat, large, solid: host._solidAt },
      });
    }
    this.chips -= count;
    // Put the small plume at a visible lip, even on an opening through
    // a thick wall. The actual launch directions stay independent of view.
    let normal = faces[offset], best = 0;
    const eye = host.camera?.position;
    if (eye) for (const face of faces) {
      const dot = face[0] * (eye.x - x - .5) + face[1] * (eye.y - y - .5) + face[2] * (eye.z - z - .5);
      if (dot > best) { normal = face; best = dot; }
    }
    this.plume(type, host.tintAt(type, 0, x, y, z), x + .5 + normal[0] * .55, y + .5 + normal[1] * .55,
      z + .5 + normal[2] * .55, normal, .5 + .5 * fill);
  }

  chip(ev) {
    const { x, y, z, v, previousProgress = 0, progress } = ev;
    if (this.chips < 1 || distanceSq(this.host.camera, x + .5, y + .5, z + .5) > this.level.range ** 2) return;
    const shape = this.get.shapeAt?.(x, y, z);
    const random = seeded(x, y, z, ev.from || v);
    let loss, solid = this.host._solidAt;
    if (shape) {
      const change = this._take(x, y, z, shape);
      if (!change) return;
      loss = sampleLoss(change, isGlassMaterial(ev.from) ? 7 : 3, random);
      if (this.rigid?.available && loss.length) {
        const [u, h, w] = loss[0];
        const shattered = isGlassMaterial(loss[0][3]);
        this.scatter(x, y, z, change.from, [ev.nx ?? u - .5, ev.ny ?? h - .5, ev.nz ?? w - .5], change, shattered ? 16 : 6);
      }
    } else {
      if (this.get(x, y, z) !== v || !v) return;
      loss = removedDamageCells(x, y, z, previousProgress, progress);
      if (!loss.length) return;
      // Only these fragments see the cosmetic cavities, matching the chunk
      // mesher. Collision for players, traces and all other particles is intact.
      const erosion = { res: DAMAGE_GRID, cells: damageCells(x, y, z, damageStage(progress)) };
      solid = solidFrom(this.get);
      solid.shapeAt = (a, b, c) => this.get.shapeAt?.(a, b, c)
        ?? (x === a && y === b && z === c && this.get(a, b, c) === v ? erosion : null);
    }
    let first = true;
    for (const [u, h, w, type = v] of loss) {
      const count = Math.min(Math.floor(this.chips), shape ? 2 : 1);
      if (!count) break;
      const mat = material(type);
      const tint = this.host.tintAt(type, 0, x, y, z);
      const normal = [u - .5, h - .5, w - .5];
      this.host.spawnParticles(x + u, y + h, z + w, count, tint, {
        random, debris: true, speed: 1.5, gravity: mat.gravity, self: mat.self,
        size: shape ? 1.5 : 1.85, stretch: mat.stretch, life: .86, outward: normal,
        fragment: { mat, solid },
      });
      this.chips -= count;
      if (first) this.plume(type, tint, x + u, y + h, z + w, normal, progress >= 1 ? .8 : .52);
      first = false;
    }
  }

  // Sweep in sub-voxel steps. Side contacts deflect horizontally, never jump
  // onto a roof. Only crossing the upper face can bring a fragment to rest.
  advance(p, dt) {
    const { mat, solid, large } = p.fragment;
    const half = CHIP_HALF * p.size * p.sy;
    if (p.resting) {
      if (solidPoint(solid, p.x, p.y - half - .005, p.z)) return;
      p.resting = false; // The surface beneath it has also given way.
    }
    const speed = Math.max(Math.abs(p.vx), Math.abs(p.vy) + p.gravity * dt, Math.abs(p.vz));
    const steps = Math.min(16, Math.max(1, Math.ceil(dt * 8.5 * speed)));
    const step = dt / steps, drag = Math.exp(-mat.drag * step);
    for (let i = 0; i < steps; i++) {
      p.vx *= drag; p.vz *= drag;
      p.vy = (p.vy - p.gravity * step) * drag;
      const x = p.x + p.vx * step, z = p.z + p.vz * step;
      if (solidPoint(solid, x, p.y, p.z)) p.vx *= -mat.bounce;
      else p.x = x;
      if (solidPoint(solid, p.x, p.y, z)) p.vz *= -mat.bounce;
      else p.z = z;
      const y = p.y + p.vy * step;
      const bottom = y - half;
      if (p.vy < 0 && solidPoint(solid, p.x, bottom, p.z)) {
        const top = this.host._surfaceOver(p.x, bottom, p.z) ?? surfaceAbove(solid.shapeAt, p.x, bottom, p.z);
        if (top > p.y + .15) { p.t = p.life; return; }
        p.y = top + half;
        if (large && !p.landed && p.vy < -3 && mat.dust && this.plumes >= 1 && this.field) {
          this.field.emit('dust', [p.x, top + .045, p.z], { count: 1, scale: .35, life: .39, speed: .32, alpha: .87, ground: top, jitter: .08 });
          this.plumes--;
        }
        p.landed = true;
        p.vx *= mat.friction;
        p.vz *= mat.friction;
        p.vy = -p.vy * mat.bounce;
        if (p.vy < .72) {
          p.vy = p.spinX = p.spinY = p.rx = p.rz = 0;
          if (p.vx ** 2 + p.vz ** 2 < .1) { p.vx = p.vz = 0; p.resting = true; break; }
        }
      } else if (p.vy > 0 && solidPoint(solid, p.x, y + half, p.z)) {
        p.vy *= -mat.bounce;
      } else p.y = y;
    }
    if (FLUID_BLOCKS.has(this.get(Math.floor(p.x), Math.floor(p.y), Math.floor(p.z)))) p.life = Math.min(p.life, p.t + .2);
  }

  addContactShadows(shadows) {
    let left = this.rigid?.shadows(shadows, this.level.shadows) ?? this.level.shadows;
    for (let i = 0; i < this.host._partCount && left; i++) {
      const p = this.host.parts[i];
      if (!p.fragment?.large || !p.landed) continue;
      const radius = CHIP_HALF * 2.05 * p.size * p.sx * Math.min(1, (1 - p.t / p.life) * 4);
      const opacity = p.fragment.mat === materials.glass ? .12 : .53;
      if (shadows.add(p.x, p.y, p.z, radius, opacity, p.sz / p.sx, p.ry)) left--;
    }
  }

  dispose() {
    this.rigid?.dispose();
    this.rigid = null;
    this.field = null;
    this.changes.clear();
  }
}
