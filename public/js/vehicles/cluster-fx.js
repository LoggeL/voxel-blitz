// Rocket truck fireworks. The pinwheel is decoration at the confirmed split.
// Each falling light belongs to a separate projectileLaunch and ends with its pid.
const CYAN = [0.01, 1.3, 4], AMBER = [4, 0.72, 0.01], WHITE = [4, 3.2, 2.4];
const SPLIT_LIFE = 0.85;
const MAX_COMETS = 32, MAX_SPLITS = 2;
const tint = id => id.charCodeAt(id.length - 1) & 1 ? CYAN : AMBER;

/** Reuses VehicleFx's instanced lamps and ParticleField. No meshes or emitters per child. */
export class ClusterFx {
  constructor(fx, sprites) {
    this.fx = fx;
    this.sprites = sprites;
    this.comets = new Map();
    this.splits = [];
    this.point = { x: 0, y: 0, z: 0 };
    this.color = [0, 0, 0];
  }

  launch(pid, o, v, g, life) {
    if (pid == null || o.length !== 3 || v.length !== 3) return false;
    const id = String(pid);
    if (this.comets.has(id)) return false;
    if (this.comets.size >= MAX_COMETS) this.comets.delete(this.comets.keys().next().value);
    this.comets.set(id, { o, v, g, life, age: 0, color: tint(id) });
    return true;
  }

  split(pos, eye) {
    // Face the open flower toward the viewer once, then leave it in world space.
    const dx = (eye?.x ?? pos[0]) - pos[0], dz = (eye?.z ?? pos[2]) - pos[2];
    const length = Math.hypot(dx, dz);
    if (this.splits.length >= MAX_SPLITS) this.splits.shift();
    this.splits.push({ pos, age: 0, x: length ? dx / length : 0, z: length ? dz / length : 1 });
    for (const color of [CYAN, AMBER]) {
      this.fx?.emit('spark', pos, { count: 18, spread: Math.PI, speed: 2.4, scale: 13, life: 1.8, color, near: true });
    }
  }

  land(pos, pid) {
    const color = tint(String(pid));
    this.fx?.emit('fire', pos, { count: 2, speed: 2, scale: 5, life: 0.65, color0: WHITE, color1: color });
    this.fx?.emit('spark', pos, { count: 7, spread: 1.1, speed: 1.6, scale: 10, life: 1.3, color, near: true });
  }

  _light(x, y, z, color, size, gain) {
    this.point.x = x; this.point.y = y; this.point.z = z;
    for (let i = 0; i < 3; i++) this.color[i] = color[i] * gain;
    this.sprites.push(this.point, this.color, size);
  }

  _flower({ pos: [x, y, z], age, x: dx, z: dz }) {
    const flash = Math.max(0, 1 - age / 0.38);
    if (flash) this._light(x, y, z, WHITE, 15 * flash, flash);
    // Two alternating tiers of sparks curl outwards and then fall. Depth
    // offsets keep the arms distinct when another player passes the bloom.
    for (let i = 0; i < 14; i++) {
      const warm = i % 2, depth = Math.sin(i * 2.4) * 0.48;
      for (let j = 0; j < 5; j++) {
        const t = (age - 0.045 * j) / SPLIT_LIFE;
        if (t <= 0) break;
        const a = i * (Math.PI / 7) + t * 1.15;
        const r = (warm ? 11 : 15) * t * (2 - t), side = Math.cos(a) * r;
        const gain = Math.min(1, (1 - age / SPLIT_LIFE) * 3) * (1 - j / 5);
        this._light(x + side * dz + depth * r * dx, y + Math.sin(a) * r - 5 * t * t,
          z - side * dx + depth * r * dz, warm ? AMBER : CYAN, 3.8 - j * 0.38, gain);
      }
    }
  }

  update(dt, eye) {
    for (let i = this.splits.length - 1; i >= 0; i--) {
      const split = this.splits[i];
      split.age += dt;
      if (split.age >= SPLIT_LIFE) this.splits.splice(i, 1);
      else this._flower(split);
    }
    for (const [id, comet] of this.comets) {
      comet.age += dt;
      if (comet.age >= comet.life) { this.comets.delete(id); continue; }
      const { o, v, g, color, age } = comet;
      // Reconstruct a short tail from the event at fixed time intervals.
      // It stays continuous at low frame rates and vanishes on the hit frame.
      for (let i = 0; i < 9; i++) {
        const t = age - i * 0.032;
        if (t < 0) break;
        const x = o[0] + v[0] * t, y = o[1] + v[1] * t - 0.5 * g * t * t, z = o[2] + v[2] * t;
        // Keep the glint small at ground level, readable across the valley.
        const distance = eye ? Math.hypot(x - eye.x, y - eye.y, z - eye.z) : 180;
        const scale = Math.min(1, distance / 12, 0.24 + distance / 190);
        this._light(x, y, z, color, scale * (i ? 2.8 - i * 0.14 : 4.2), Math.min(1, age * 4) * (1 - i / 9));
      }
    }
  }

  clear() {
    this.splits.length = 0;
    this.comets.clear();
  }
}
