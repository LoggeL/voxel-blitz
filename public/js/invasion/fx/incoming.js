/**
 * What the Choir throws at the front without looking: stray rounds that go past the ears, flak over the trench and
 * the shells of its batteries (server: strayfire.js, barrage.js).
 *
 *   ['stray', ox, oy, oz, ex, ey, ez, hit]        one round from o to e at STRAY_SPEED; hit 1: it struck something there
 *   ['flak', x, y, z]                             one burst in the air
 *   ['barrage', pattern, side, x, z, shells]      a battery fires: flashes and thunder behind the Forge
 *   ['telegraph', ...] and ['boom', ...] in the style 'howitzer': the shell that falls into the ring, and its dirt
 *
 * The panic of a near one is the server's (shared/suppression-rules.js); this file only adds the crack, a flinch of
 * the hands and a flicker at the edge of the view. Tracers and bursts share the pools of fx/ambience.js (ctx.far).
 */
import { bearingDeg } from '../../ui/damage-direction.js';
import { displaySettings } from '../../ui/display-settings.js';

/** m/s; STRAY.speed of the server. */
export const STRAY_SPEED = 300;
/** A round this close cracks, and this close makes the hands jump. */
const HEAR = 9, FLINCH = 3;
const FALL_S = 0.62;

/** Closest point of the segment a-b to p: { t 0..1, distance, point }. */
export function closestPass(a, b, p) {
  const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2], len = dx * dx + dy * dy + dz * dz || 1;
  const t = Math.max(0, Math.min(1, ((p.x - a[0]) * dx + (p.y - a[1]) * dy + (p.z - a[2]) * dz) / len));
  const point = [a[0] + dx * t, a[1] + dy * t, a[2] + dz * t];
  return { t, point, distance: Math.hypot(p.x - point[0], p.y - point[1], p.z - point[2]) };
}

export function create(ctx) {
  ctx.fx?.registerStyle('howitzer', { color: '#ff5a24', width: 2.6, len: 22, blast: 'shell' });
  /** Things that happen when a round or shell arrives: { at, run }. */
  let later = [], clock = 0, gunAt = 0, crackAt = 0, flinchAt = 0, tickAt = 0, seen = 0;
  const between = (a, b) => a + (b - a) * Math.random();
  const soon = (delay, run) => { if (later.length < 400) later.push({ at: clock + delay, run }); };

  function passing(pass) {
    const near = 1 - pass.distance / HEAR;
    if (clock >= crackAt) {
      crackAt = clock + 0.055;
      ctx.sound?.('snapBy', pass.point, { args: [near], gain: 0.35 + 0.6 * near, ref: 3, max: 30, priority: 2.2, cat: 'impact', travel: false });
      if (pass.distance < 5) ctx.sfx?.bulletWhiz?.(0.3 + 0.45 * near, { pos: pass.point });
    }
    if (pass.distance >= FLINCH || clock < flinchAt || !ctx.player?.alive) return;
    flinchAt = clock + 0.16;
    const k = 1 - pass.distance / FLINCH;
    const angleDeg = bearingDeg(ctx.camera?.position, ctx.player?.view?.yaw, { x: pass.point[0], z: pass.point[2] });
    ctx.hud?.setPainImpulse?.(angleDeg == null ? 0.1 + 0.18 * k : { intensity: 0.1 + 0.18 * k, angleDeg });
    ctx.app?.rig?.flinch?.(0.3 + 0.5 * k);
  }

  function impact(at, dir) {
    const eye = ctx.camera?.position, d = eye ? Math.hypot(at[0] - eye.x, at[1] - eye.y, at[2] - eye.z) : 99;
    if (d > 70) return;
    // Back off the surface, or the dust is born inside it.
    const p = [at[0] - dir[0] * 0.15, at[1] - dir[1] * 0.15, at[2] - dir[2] * 0.15];
    ctx.fx?.sparks(p[0], p[1], p[2], 5, { speed: 6, size: 0.8, life: 0.26 });
    ctx.fx?.emit('dust', p, { count: 3, scale: 0.5 });
    if (d < 40 && clock >= tickAt) {
      tickAt = clock + 0.07;
      ctx.sound?.('impactTick', p, { args: ['bolt'], gain: 0.6, ref: 4, max: 45, priority: 0.6, cat: 'impact' });
    }
  }

  const handlers = {
    stray([, ox, oy, oz, ex, ey, ez, hit]) {
      const from = [ox, oy, oz], to = [ex, ey, ez], far = ctx.far, length = Math.hypot(ex - ox, ey - oy, ez - oz);
      if (!(length > 1)) return;
      seen++;
      const dir = [(ex - ox) / length, (ey - oy) / length, (ez - oz) / length], flight = length / STRAY_SPEED;
      // The streak fades over the last quarter of its life; behind what it hits nobody sees it.
      far?.tracer(far.CHOIR, ox, oy, oz, far.clock, dir[0] * STRAY_SPEED, dir[1] * STRAY_SPEED, dir[2] * STRAY_SPEED, flight / (hit ? 0.74 : 1), 0, 0.03, 0.011);
      if (clock >= gunAt) {
        gunAt = clock + 0.06;
        far?.burst(far.FLASH, ox, oy, oz, far.clock, 0.16, between(1.6, 2.6));
        ctx.sound?.('farGun', from, { gain: 0.7, ref: 26, max: 330, priority: 0.7, cat: 'shot' });
      }
      const eye = ctx.camera?.position, pass = eye ? closestPass(from, to, eye) : null;
      if (pass && pass.distance < HEAR && pass.t > 0.05) soon(pass.t * flight, () => passing(pass));
      if (hit) soon(flight, () => impact(to, dir));
    },
    flak([, x, y, z]) {
      const far = ctx.far, calm = displaySettings().reducedMotion === true;
      seen++;
      far?.burst(far.FLASH, x, y, z, far.clock, 0.4, between(8, 11));
      far?.burst(far.FLAK, x, y, z, far.clock, between(4.5, 6.5), between(4, 5.5), between(-1, 1), between(-0.5, 1), between(-1, 1));
      far?.burst(far.KILL, x, y, z, far.clock + 0.05, between(3, 4), between(2.4, 3.2));
      // Splinters: short streaks away from the burst.
      for (let i = 0; i < 7; i++) {
        const a = Math.random() * Math.PI * 2, u = between(-0.9, 0.5), s = between(38, 70), r = Math.sqrt(1 - u * u);
        far?.tracer(far.CHOIR, x, y, z, far.clock + 0.01, Math.cos(a) * r * s, u * s, Math.sin(a) * r * s, between(0.22, 0.42), 20, 0.05, 0.02);
      }
      ctx.sound?.('flakBurst', [x, y, z], { gain: 0.95, ref: 20, max: 320, priority: 2.4, cat: 'boom' });
      const eye = ctx.camera?.position, d = eye ? Math.hypot(x - eye.x, y - eye.y, z - eye.z) : 99;
      if (!calm && d < 45) ctx.fx?.shake(0.22 * (1 - d / 45));
    },
    barrage([, , side, x, z, shells]) {
      const far = ctx.far, forge = ctx.mapMeta?.invasion?.forge, east = Number.isFinite(forge?.x1) ? forge.x1 : x + 220;
      const gx = east + 70, gy = 52, gz = 160 + ({ north: -120, south: 120 }[side] ?? 0);
      const guns = Math.min(6, Math.max(3, Math.round((shells || 6) / 3)));
      for (let i = 0; i < guns; i++) {
        const t = i * between(0.16, 0.3), fx = gx + between(-35, 35), fz = gz + between(-45, 45);
        far?.burst(far.FLASH, fx, gy, fz, far.clock + t, 0.8, between(60, 105));
        // Out of the muzzle and into the clouds; the way down belongs to the ring it falls into.
        const d = Math.hypot(x - fx, z - fz) || 1;
        far?.tracer(far.SHELL, fx, gy, fz, far.clock + t + 0.05, (x - fx) / d * 62, 190, (z - fz) / d * 62, 1.9, 20, 0.35, 0.9);
        ctx.sound?.('battery', [fx, gy, fz], { gain: 1, ref: 95, max: 900, priority: 2, cat: 'boom', delay: t });
      }
    },
    telegraph([, x, y, z, , ms, style]) {
      if (style !== 'howitzer') return;
      const far = ctx.far, vx = between(-105, -70), vz = between(-14, 14), vy = -240, at = Math.max(0, (Number(ms) || 0) / 1000 - FALL_S);
      far?.tracer(far.SHELL, x - vx * FALL_S, y - vy * FALL_S, z - vz * FALL_S, far.clock + at, vx, vy, vz, FALL_S / 0.8, 0, 0.13, 0.12);
    },
    boom([, x, y, z, radius, style]) {
      if (style !== 'howitzer') return;
      const far = ctx.far;
      far?.burst(far.KILL, x, y + 1.6, z, far.clock, between(2.6, 3.6), radius * 1.05, 0, 5, 0);
      far?.burst(far.PUFF, x, y + 2.6, z, far.clock + 0.12, between(3.6, 5), radius * 0.9, 0, 1.5, 0);
      ctx.fx?.emit('dust', [x, y + 0.5, z], { count: 6, scale: 1.2 });
      ctx.fx?.shards(x, y + 0.6, z, 10, 0.12);
    },
  };

  return {
    onEvent(entry) { handlers[entry[0]]?.(entry); },
    update(dt) {
      clock += Math.min(0.1, Math.max(0, dt || 0));
      for (let i = 0; i < later.length;) {
        const row = later[i];
        if (row.at > clock) { i++; continue; }
        later[i] = later[later.length - 1];
        later.pop();
        row.run();
      }
    },
    /** Live counts, for captures and tests. */
    stats: () => ({ waiting: later.length, seen }),
    dispose() { later = []; },
  };
}
