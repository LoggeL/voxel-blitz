/**
 * What the player sees around a unit that is shot apart: the sink the UnitView talks to (view.fx).
 *
 *   plate(unit, hole, step)      a plate came off a living unit
 *   death(unit, fate)            the killing blow; fate.how as in units/deaths.js
 *   stage(unit, x, y, z, k)      a secondary blast on a big unit going down, k -> 1
 *   blaze(x, y, z, size)         a tongue of flame on a dying boss
 *   end(unit, fate)              a death pose is over and the unit breaks apart
 *   bounce(body, speed)          a heavy piece hits the ground
 *   trail(body, size), flame(body, k)   smoke behind a flying part, fire on a burning one
 *
 * Fireballs are rationed (blast): when many units die at once only the first ones flash, the others throw
 * sparks, plates and smoke, so a mass death stays readable. A forced blast always comes.
 */
const RATION = 3, REFILL = 4.5;       // fireballs in a burst, and per second after it
const SPARK = 0xffc061, HOT = 0xff7a1a, ICHOR = 0xff8a1e, OIL = 0x14100c;
const FAR = 140;
/** Darker than the presets: under the map's light those read as white steam. */
const GRIT = [0.3, 0.275, 0.235], CHAR = [0.07, 0.065, 0.06], ASH = [0.17, 0.16, 0.15];
const DUST = { color0: GRIT, color1: GRIT, alpha: 0.6 }, SMOKE = { color0: CHAR, color1: ASH, alpha: 0.75 };

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const spread = r => (Math.random() * 2 - 1) * r;

export function createDeathFx(ctx, fx, shards) {
  let ration = RATION, last = -1, clock = 0;
  const pos = [0, 0, 0], velocity = [0, 0, 0];
  const at = (x, y, z) => { pos[0] = x; pos[1] = y; pos[2] = z; return pos; };
  const distance = (x, y, z) => {
    const eye = ctx.camera?.position;
    return eye ? Math.hypot(x - eye.x, y - eye.y, z - eye.z) : 0;
  };
  const drops = (x, y, z, count, tint, options) => ctx.effects?.impacts?.spawnParticles(x, y, z, Math.round(count), tint, options);

  /** A fireball if the ration allows, else its sparks and smoke alone. Returns whether it flashed. */
  function blast(x, y, z, radius, style = 'core', force = false) {
    const crowded = clock - last < 0.09;
    if (force || (ration >= 1 && !crowded)) {
      ration = Math.max(0, ration - 1);
      last = clock;
      fx.explosion(x, y, z, radius, style);
      return true;
    }
    fx.sparks(x, y, z, Math.round(5 + radius * 3), { color: HOT, speed: 6 + radius, size: 1.1, life: 0.5 });
    fx.emit('smoke', at(x, y, z), { count: Math.round(2 + radius), scale: 0.4 + radius * 0.16, ...SMOKE });
    fx.shakeAt(x, y, z, radius * 0.6);
    return false;
  }

  /** Oil and glowing coolant thrown along the shot. */
  function spray(x, y, z, dx, dz, k) {
    const fan = [dx * 5.5 * Math.sqrt(k), 1.6, dz * 5.5 * Math.sqrt(k)];
    drops(x, y, z, 9 * k, OIL, { speed: 2.4, gravity: 17, size: 0.055 + 0.012 * k, life: 1.1, debris: true, spread: 0.08, velocity: fan });
    drops(x, y, z, 11 * k, ICHOR, { speed: 3.4, gravity: 15, size: 1.05, life: 0.55, sparks: true, velocity: fan });
  }

  const soot = (x, y, z, size, strength) => ctx.effects?.projectiles?.explosions?.scorch?.place?.(x, y + 0.3, z, size, strength, Math.random() * 6.28);

  /** Where the killing shot struck, or the middle of the body. */
  function wound(unit) {
    const h = unit.def.height;
    return unit.hitPart >= 0 && Math.abs(unit.hitY - unit.y) < h * 1.5 && Math.hypot(unit.hitX - unit.x, unit.hitZ - unit.z) < unit.def.radius * 3 + 1
      ? [unit.hitX, unit.hitY, unit.hitZ] : [unit.x, unit.y + h * 0.6, unit.z];
  }

  const sink = {
    blast,

    plate(unit, hole, step) {
      const { x, y, z, nx, nz } = hole, h = unit.def.height, big = clamp(Math.sqrt(h / 2), 0.7, 3);
      if (distance(x, y, z) > FAR) return;
      const l = Math.hypot(nx, nz) || 1;
      shards?.burst(x, y, z, { count: Math.round(1 + big * 1.6), size: 0.34 * big, force: 0.75, dx: nx / l, dz: nz / l, vx: unit.vx || 0, vz: unit.vz || 0, up: 0.7, soot: 0.15 * step });
      fx.sparks(x, y, z, Math.round(9 * big), { color: SPARK, speed: 7, size: 1.05, life: 0.4 });
      fx.sparks(x, y, z, Math.round(4 * big), { color: HOT, speed: 4, size: 1.3, life: 0.6 });
      fx.emit('smoke', at(x, y, z), { count: Math.round(1 + big), scale: 0.4 * big, ...SMOKE });
    },

    death(unit, fate) {
      const def = unit.def, h = def.height, big = clamp(h / 2, 0.6, 4), d = distance(unit.x, unit.y, unit.z);
      if (d > FAR * 2) return;
      const [x, y, z] = wound(unit), near = d < FAR, mid = unit.y + h * 0.5;
      if (fate.how === 'burst') {
        const k = Math.min(1.8, 0.8 + fate.over * 0.5);
        blast(unit.x, mid, unit.z, clamp((0.55 + h * 0.42) * k, 0.8, 6), 'core');
        spray(x, y, z, fate.dx, fate.dz, 1.6 * big);
        fx.sparks(unit.x, mid, unit.z, Math.round(14 * big), { color: HOT, speed: 8 + big * 2, size: 1.25, life: 0.6 });
        if (near) {
          shards?.burst(unit.x, mid, unit.z, { count: Math.round(5 + 4 * big * k), size: 0.26 * Math.sqrt(big) + 0.1, force: 0.9 + 0.35 * k, dx: fate.dx * 0.7, dz: fate.dz * 0.7, vx: (unit.vx || 0) * 0.6, vz: (unit.vz || 0) * 0.6, soot: 0.4 });
          fx.emit('smoke', at(unit.x, mid, unit.z), { count: Math.round(3 + 2 * big), scale: 0.6 * big, ...SMOKE });
          fx.emit('ember', at(unit.x, mid, unit.z), { count: Math.round(6 * big), scale: 0.7 });
          soot(unit.x, unit.y, unit.z, 1.1 + def.radius * 1.6, 0.75);
        }
        return;
      }
      if (fate.how === 'crush') {
        drops(unit.x, unit.y + 0.2, unit.z, 16 * big, OIL, { speed: 5, gravity: 18, size: 0.07, life: 1.2, debris: true, spread: 0.3, radial: 7 });
        fx.sparks(unit.x, unit.y + 0.3, unit.z, Math.round(16 * big), { color: ICHOR, speed: 7, size: 1, life: 0.4 });
        shards?.burst(unit.x, unit.y + 0.3, unit.z, { count: Math.round(5 + 3 * big), size: 0.24, force: 0.8, up: 0.5, soot: 0.3 });
        fx.emit('dust', at(unit.x, unit.y + 0.2, unit.z), { count: 6, scale: 0.7, ...DUST });
        soot(unit.x, unit.y, unit.z, 1 + def.radius, 0.6);
        return;
      }
      if (fate.cause === 'fire') {
        fx.emit('fire', at(unit.x, mid, unit.z), { count: Math.round(5 * big), scale: 0.6 * Math.sqrt(big), jitter: def.radius });
        fx.emit('ember', at(unit.x, mid, unit.z), { count: Math.round(8 * big), scale: 0.8 });
        return;
      }
      // Shot down: everything leaves the body where the shot does.
      spray(x, y, z, fate.dx, fate.dz, fate.limb >= 0 ? 1.7 : 1);
      fx.sparks(x, y, z, Math.round(8 * Math.sqrt(big)), { color: SPARK, speed: 7, size: 1, life: 0.35 });
      if (!near) return;
      if (fate.how === 'ragdoll') soot(unit.x + fate.dx * h * 0.45, unit.y, unit.z + fate.dz * h * 0.45, 0.7 + def.radius * 1.2, 0.55);
      fx.emit('smoke', at(x, y, z), { count: 2, scale: 0.45 * Math.sqrt(big), ...SMOKE });
      shards?.burst(x, y, z, { count: fate.limb >= 0 ? 4 : 2, size: 0.2 * Math.sqrt(big), force: 0.6, dx: fate.dx, dz: fate.dz, vx: (unit.vx || 0) * 0.6, vz: (unit.vz || 0) * 0.6 });
    },

    stage(unit, x, y, z, k) {
      const boss = unit.def.boss, big = clamp(Math.sqrt(unit.def.height / 2), 1, 3.4), d = distance(x, y, z);
      if (d > FAR * 2.5) return;
      // A boss is a burning building: bigger blasts that always flash, and fire that stands on it in between.
      blast(x, y, z, ((0.9 + 0.7 * k) * big + 0.4) * (boss ? 1.55 : 1), 'core', boss);
      if (boss) {
        fx.emit('fire', at(x, y, z), { count: Math.round(14 + 10 * k), scale: 1.1 * big, jitter: unit.def.radius * 0.45, speed: 0.8 });
        fx.emit('smoke', at(x, y + 1, z), { count: Math.round(6 + 5 * k), scale: 1.5 * big, jitter: unit.def.radius * 0.4, ...SMOKE });
        fx.emit('ember', at(x, y, z), { count: 22, scale: 1.2, jitter: unit.def.radius * 0.5 });
      }
      fx.sparks(x, y, z, Math.round(12 * big), { color: HOT, speed: 9 + big, size: 1.4, life: 0.7 });
      shards?.burst(x, y, z, { count: Math.round(3 + 2 * big), size: 0.3 * big, force: 0.9 + 0.2 * big, soot: 0.4 });
      fx.emit('smoke', at(x, y, z), { count: Math.round(3 * big), scale: 0.6 * big, ...SMOKE });
      fx.shakeAt(x, y, z, 2 * big);
    },

    blaze(x, y, z, size) {
      if (distance(x, y, z) > FAR * 2) return;
      fx.emit('fire', at(x, y, z), { count: 2, scale: size * 1.5, speed: 1.3, life: 1.5, jitter: size * 0.35 });
      if (Math.random() < 0.45) fx.emit('smoke', at(x, y + size, z), { count: 1, scale: size * 1.3, color0: CHAR, color1: ASH, alpha: 0.8 });
      if (Math.random() < 0.3) fx.emit('ember', at(x, y, z), { count: 2, scale: 1.2, jitter: size });
    },

    end(unit, fate) {
      const def = unit.def, big = clamp(def.height / 2, 0.6, 2);
      if (fate.how === 'burst') {
        // A flyer hits the ground.
        const y = unit.y + 0.3;
        blast(unit.x, y, unit.z, 1.1 + def.height * 0.7, 'core');
        fx.sparks(unit.x, y, unit.z, Math.round(16 * big), { color: HOT, speed: 9, size: 1.2, life: 0.5 });
        shards?.burst(unit.x, y, unit.z, { count: 7, size: 0.24, force: 0.9, vx: unit.vx * 0.5, vz: unit.vz * 0.5, soot: 0.4 });
        fx.emit('dust', at(unit.x, y, unit.z), { count: 6, scale: 0.8, ...DUST });
        soot(unit.x, unit.y, unit.z, 1.3, 0.7);
      } else if (fate.how === 'settle') fx.emit('dust', at(unit.x, unit.y + 0.15, unit.z), { count: 3, scale: 0.5 * big, ...DUST });
    },

    bounce(body, speed) {
      const y = body.y - Math.min(body.radius * 0.6, 1.5), k = clamp(body.radius, 0.4, 3);
      if (distance(body.x, y, body.z) > FAR * 0.7) return;
      fx.emit('dust', at(body.x, y, body.z), { count: Math.round(1 + 2 * k), scale: 0.35 + 0.35 * k, ...DUST });
      if (speed > 4) fx.sparks(body.x, y + 0.1, body.z, Math.round(3 + 3 * k), { color: SPARK, speed: 4 + k, size: 0.9, life: 0.3 });
      if (k > 1.2 && speed > 4) fx.shakeAt(body.x, y, body.z, k * 1.2);
    },

    trail(body, size) {
      velocity[0] = body.vx * 0.12; velocity[1] = 0.3; velocity[2] = body.vz * 0.12;
      const k = clamp(body.radius * 0.9 * (size || 1), 0.22, 1.8);
      fx.emit('smoke', at(body.x, body.y, body.z), { count: 1, scale: 0.55 * k, velocity, color0: CHAR, alpha: 0.8 });
      if (Math.random() < 0.6) fx.emit('ember', at(body.x, body.y, body.z), { count: 1, scale: 0.8, velocity });
    },

    flame(body, k) {
      const s = clamp(body.radius, 0.3, 1.4);
      fx.emit('fire', at(body.x + spread(s * 0.4), body.y, body.z + spread(s * 0.4)), { count: 2, scale: (0.4 + 0.4 * k) * s * 1.9, speed: 0.6, jitter: s * 0.4 });
      if (Math.random() < 0.35) fx.emit('smoke', at(body.x, body.y + 0.3, body.z), { count: 1, scale: 0.6 * s, color0: CHAR, alpha: 0.7 });
    },

    update(dt) {
      clock += dt;
      ration = Math.min(RATION, ration + REFILL * dt);
    },
  };
  return sink;
}
