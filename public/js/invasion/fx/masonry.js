/**
 * Flying masonry: the stones, dust and shake of walls, houses and towers coming apart. One pool of instanced
 * chunks (drawn by ./structures.js with its own mesh), fed by what the server says broke:
 *   ['wallfall', id, x, y, z, dirX, dirZ, height, width, byChoir]   a player wall goes over along (dirX, dirZ)
 *   ['ram', x, y, z, dirX * 100, dirZ * 100, blocks]                a hull drives through masonry
 *   ['topple', x, y, z, dirX, dirZ, height, width]                  a tower starts to fall along (dirX, dirZ)
 */
export const CHUNKS = 640;
const STONE = [0x9a968e, 0x7d7a73, 0xb8b2a5, 0x6f665c], STONE_DUST = [0.25, 0.22, 0.18], PALE = [0.33, 0.29, 0.25];
const RANGE = 220;
/** How long a tower takes from the first crack to lying there (FALLING_RULES.tower.landMs). */
const FALL_SECONDS = 1.35;
const rand = (a, b) => a + Math.random() * (b - a);

/** @param put (x, y, z, sx, sy, sz, tint, yaw, pitch) writes one chunk instance. */
export function createMasonry(ctx, put) {
  const chunks = [], tasks = [];
  let time = 0;
  const after = (seconds, fn) => { if (tasks.length < 96) tasks.push({ at: time + seconds, fn }); };
  const far = (x, z) => {
    const c = ctx.camera?.position;
    return !!c && Math.hypot(x - c.x, z - c.z) > RANGE;
  };
  const dust = (x, y, z, count, scale, options) => ctx.fx?.emit('dust', [x, y, z], { count, scale, alpha: 0.6, color0: STONE_DUST, color1: PALE, ...options });

  function chunk(x, y, z, vx, vy, vz, size, tint, life = rand(4.5, 7.5)) {
    if (chunks.length >= CHUNKS) chunks.shift();
    chunks.push({ x, y, z, vx, vy, vz, rx: Math.random() * 6, ry: Math.random() * 6, spin: rand(-7, 7),
      sx: size * rand(0.7, 1.5), sy: size * rand(0.6, 1.2), sz: size, tint, life });
  }

  /** `count` stones out of a slab `width` across and `height` tall, thrown along (dx, dz). */
  function spray(x, y, z, dx, dz, { count, width, height, speed, big = 0.55, tones = STONE }) {
    for (let i = 0; i < count; i++) {
      const across = rand(-0.5, 0.5) * width, up = Math.random() * height, v = speed * rand(0.35, 1) * (0.6 + 0.6 * up / Math.max(1, height));
      const side = rand(-0.22, 0.22) * speed;
      chunk(x - dz * across, y + up, z + dx * across, dx * v - dz * side, rand(-0.5, 3.2), dz * v + dx * side,
        0.13 + Math.random() * Math.random() * big, tones[Math.floor(Math.random() * tones.length)]);
    }
  }

  function wallfall([, , x, y, z, dx, dz, height, width, choir]) {
    if (far(x, z)) return;
    spray(x, y, z, dx, dz, { count: 46 + width * 6, width, height, speed: choir ? 9.5 : 7, big: 0.75 });
    // The blast of dust runs ahead of the stones, low over the ground.
    for (let i = 0; i < width; i++) {
      const a = i + 0.5 - width / 2, px = x - dz * a, pz = z + dx * a;
      dust(px, y + 0.7, pz, 5, 2, { dir: [dx, 0.12, dz], speed: rand(7, 12), spread: 0.3, life: 1.5 });
      dust(px, y + height * 0.7, pz, 3, 1.7, { dir: [dx, -0.1, dz], speed: 4, spread: 0.7, life: 2 });
    }
    ctx.fx?.shakeAt?.(x, y + 1, z, 8);
    after(0.38, () => {
      const reach = height * 0.8;
      for (let i = 0; i < 5; i++) dust(x + dx * reach * rand(0.6, 1.2) - dz * rand(-0.5, 0.5) * width, y + 0.4, z + dz * reach * rand(0.6, 1.2) + dx * rand(-0.5, 0.5) * width, 4, 2.4, { speed: 2.5, spread: 1.4, life: 2.6 });
      ctx.fx?.shakeAt?.(x + dx * reach, y, z + dz * reach, 5);
    });
  }

  function ram([, x, y, z, dx100, dz100, blocks]) {
    if (far(x, z)) return;
    const dx = dx100 / 100, dz = dz100 / 100, k = Math.min(1.6, 0.5 + blocks / 30);
    spray(x, y - 1, z, dx, dz, { count: Math.round(14 * k), width: 3.4, height: 3, speed: 8, big: 0.6 });
    dust(x, y, z, Math.round(9 * k), 2.1, { dir: [dx, 0.2, dz], speed: 6, spread: 0.6, life: 1.8 });
    dust(x, y - 1, z, 4, 1.7, { dir: [-dx, 0.3, -dz], speed: 3, spread: 0.8, life: 1.6 });
    ctx.fx?.shakeAt?.(x, y, z, 4 * k);
  }

  function topple([, x, y, z, dx, dz, height, width]) {
    if (far(x, z)) return;
    const half = width / 2, at = d => { const px = x + dx * d, pz = z + dz * d; return [px, ctx.groundAt?.(px, y + 3, pz) ?? y, pz]; };
    // The feet burst toward the fall; grit rains off the leaning side and marks where it is going to lie.
    spray(x + dx * half, y, z + dz * half, dx, dz, { count: 26, width, height: 3, speed: 6 });
    dust(x + dx * half, y + 1, z + dz * half, 14, 2.4, { dir: [dx, 0.25, dz], speed: 5, spread: 0.8, life: 2.2 });
    ctx.fx?.shakeAt?.(x, y + 2, z, 6);
    for (let i = 0; i < 9; i++) after(0.12 + i * 0.1, () => {
      const up = height * rand(0.4, 1), lean = up * (0.15 + i * 0.05);
      spray(x + dx * (half + lean), y + up * 0.8, z + dz * (half + lean), dx, dz, { count: 3, width, height: 1, speed: 3, big: 0.4 });
      dust(x + dx * (half + lean), y + up * 0.75, z + dz * (half + lean), 2, 1.8, { dir: [dx * 0.4, -1, dz * 0.4], speed: 5, spread: 0.3, life: 1.2 });
    });
    // Down: the length of it slams the lane, dust runs out to both sides.
    const steps = Math.min(10, Math.ceil(height / 2.5));
    for (let i = 0; i < steps; i++) after(FALL_SECONDS - 0.25 + i * 0.045, () => {
      const [px, py, pz] = at(half + (i + 0.5) / steps * height);
      for (const side of [-1, 1]) dust(px - dz * side * half * 0.7, py + 0.5, pz + dx * side * half * 0.7, 5, 2.8, { dir: [-dz * side, 0.18, dx * side], speed: rand(6, 11), spread: 0.35, life: 2.6 });
      spray(px, py + 0.5, pz, dx, dz, { count: 5, width: width * 1.2, height: 1.5, speed: 5, big: 0.8 });
      if (i % 3 === 0) ctx.fx?.shakeAt?.(px, py, pz, 9);
    });
  }

  /** A few stones spall off where a wall was hit. */
  function chips(x, y, z, dx, dz, tones, k) {
    if (far(x, z)) return;
    spray(x, y, z, dx, dz, { count: 5 + Math.round(k * 7), width: 1.2, height: 1, speed: 4.5, big: 0.3, tones });
    dust(x, y + 0.5, z, 4, 0.9 + k * 0.5, { dir: [dx, 0.2, dz], speed: 2.5, spread: 0.8 });
  }

  const handlers = { wallfall, ram, topple };
  return {
    chunk, spray, chips,
    get busy() { return chunks.length > 0; },
    onEvent(entry) { handlers[entry[0]]?.(entry); },
    update(dt, draw) {
      time += dt;
      for (let i = tasks.length - 1; i >= 0; i--) if (tasks[i].at <= time) { const [task] = tasks.splice(i, 1); task.fn(); }
      if (!draw) return;
      let keep = 0;
      for (const c of chunks) {
        c.life -= dt;
        if (c.life <= 0) continue;
        c.vy -= 19 * dt;
        let nx = c.x + c.vx * dt, ny = c.y + c.vy * dt, nz = c.z + c.vz * dt;
        if (c.vy < 0 && ctx.getBlock(Math.floor(nx), Math.floor(ny - c.sy / 2), Math.floor(nz))) {
          ny = Math.floor(ny - c.sy / 2) + 1 + c.sy / 2;
          if (ny > c.y + 0.6) { nx = c.x; nz = c.z; ny = c.y; c.vx *= -0.3; c.vz *= -0.3; }
          c.vy = c.vy < -5 ? -c.vy * 0.22 : 0;
          c.vx *= 0.6; c.vz *= 0.6; c.spin *= 0.5;
        }
        c.x = nx; c.y = ny; c.z = nz;
        c.rx += c.spin * dt; c.ry += c.spin * 0.6 * dt;
        const s = Math.min(1, c.life);
        put(c.x, c.y, c.z, c.sx * s, c.sy * s, c.sz * s, c.tint, c.ry, c.rx);
        chunks[keep++] = c;
      }
      chunks.length = keep;
    },
    dispose() { chunks.length = tasks.length = 0; },
  };
}
