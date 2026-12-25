/**
 * LITANY on the screen: what a wave's rule looks and sounds like (server: extras/litany/, table: shared/invasion/extras/litany.js).
 *
 *   chip.js    name and rule under the strip with the defense lines, before the wave
 *   looks.js   what it does to sky, light and ground
 *   bodies.js  how bodies turn, bow, fall over and deflate
 *   pieces.js  the bell, the banner, candles, pebbles, oil
 *
 * Which litany is in force, the time of the bell and who carries a banner come from the state (state.x.litany), so somebody
 * who joins late sees the same; the fx only add what happens at a moment.
 */
import { LITANIES, litanyDef } from '../../../../../shared/invasion/extras/litany.js';
import { Glows } from '../../fx/sky.js';
import { weatherLook } from '../../../engine/conquest-weather-view.js';
import { LOOKS } from './looks.js';
import { LitanyChip } from './chip.js';
import { POSES, acts, balloon, straighten } from './bodies.js';
import { BELL, LINK, POLE, Pieces, Slicks, Stroke, balloonGeometry, bellGeometry, candleGeometry, clapperGeometry, clothGeometry, linkGeometry, pebbleGeometry, poleGeometry, waveCloth } from './pieces.js';

const TAU = Math.PI * 2;
/** Seconds a sung-out litany stays on the chip. */
const DONE_S = 5.5;
const CANDLES = 72, BALLOONS = 130, GLOWS = 260, PEBBLES = 120, LINKS = 26, BANNERS = 4;
const PEBBLE_REACH = 24;
const clamp01 = v => (v < 0 ? 0 : v > 1 ? 1 : v);
const smooth = k => { const t = clamp01(k); return t * t * (3 - 2 * t); };

export function create(ctx) {
  const chip = new LitanyChip();
  const material = ctx.units?.material ?? null;
  const looks = {};
  let state = null, id = null, wave = 0, tolls = 0, time = 0, done = null, chipKey = null, joined = true;
  let glows = null, slicks = null, stroke = null;
  const pieces = {};
  const at = [0, 0, 0];

  // Built by warm(), or when first needed.
  const make = {
    candle: () => new Pieces(ctx.root, candleGeometry(), material, CANDLES, 'candles'),
    balloon: () => new Pieces(ctx.root, balloonGeometry(), material, BALLOONS, 'balloons'),
    pebble: () => new Pieces(ctx.root, pebbleGeometry(), material, PEBBLES, 'pebbles'),
    bell: () => new Pieces(ctx.root, bellGeometry(), material, 1, 'bell'),
    clapper: () => new Pieces(ctx.root, clapperGeometry(), material, 1, 'clapper'),
    link: () => new Pieces(ctx.root, linkGeometry(), material, LINKS, 'chain'),
    pole: () => new Pieces(ctx.root, poleGeometry(), material, BANNERS, 'poles'),
    cloth: () => new Pieces(ctx.root, clothGeometry(), material, BANNERS, 'cloths'),
  };
  const piece = name => (pieces[name] ??= material ? make[name]() : null);
  const glow = () => (glows ??= ctx.root ? new Glows(ctx.root, GLOWS) : null);
  /** Every unit that is drawn and alive, gathered once per frame. */
  const living = [];

  // ---- one act per litany: { start(), update(dt, frame, on), stop() }; `on` is false while it fades ---------------------

  const eyeOf = frame => (frame?.camera ?? ctx.camera)?.position ?? null;

  // LOW GRAVITY: gravel rises off the ground and hangs about.
  const pebbles = [];
  let lift = 0;
  function pebble(p, eye, anywhere) {
    const a = Math.random() * TAU, r = PEBBLE_REACH * Math.sqrt(Math.random());
    p.x = eye.x + Math.cos(a) * r; p.z = eye.z + Math.sin(a) * r;
    p.y0 = ctx.groundAt(p.x, eye.y + 4, p.z);
    p.top = 2.5 + Math.random() * 7; p.v = 0.35 + Math.random() * 0.75; p.size = 0.035 + 0.15 * Math.random() ** 3;
    p.h = anywhere ? Math.random() * p.top : 0; p.turn = Math.random() * TAU; p.spin = (Math.random() - 0.5) * 2.4;
  }
  const gravity = { floatAt: 0, update(dt, frame, on) {
    const eye = eyeOf(frame), mesh = piece('pebble');
    lift += ((on ? 1 : 0) - lift) * (1 - Math.exp(-dt / 0.8));
    if (!eye || !mesh) return on;
    if (!pebbles.length) for (let i = 0; i < PEBBLES; i++) { const p = {}; pebble(p, eye, true); pebbles.push(p); }
    mesh.begin();
    if (lift > 0.02) for (const p of pebbles) {
      p.h += p.v * dt * (on ? 1 : -4); p.turn += p.spin * dt;
      if (p.h > p.top || (p.x - eye.x) ** 2 + (p.z - eye.z) ** 2 > (PEBBLE_REACH + 3) ** 2) pebble(p, eye, false);
      const k = Math.min(1, p.h * 4) * Math.min(1, (p.top - p.h) * 1.4) * lift;
      if (k > 0.05) mesh.put(p.x, p.y0 + Math.max(0, p.h) + 0.03, p.z, p.turn, p.size * k, 1, p.turn * 0.7, p.turn * 0.4);
    }
    mesh.end();
    if (on && (this.floatAt -= dt) <= 0) {
      this.floatAt = 1.1 + Math.random() * 1.6;
      for (const u of living) if (acts(u) && u.dist < 55) { ctx.sound?.('litanyFloat', [u.x, u.y + 1, u.z], { cat: 'unit', gain: 0.5, ref: 8, max: 70, priority: 0.5 }); break; }
    }
    return lift > 0.02;
  }, start() { const rigid = ctx.units?.deaths?.rigid; if (rigid) rigid.pull = litanyDef('gravity').body.gravity; },
  stop() { const rigid = ctx.units?.deaths?.rigid; if (rigid) rigid.pull = 1; } };

  // HELIUM CHOIR: a gas bag on a string over every one of them; they squeak, and they go out like balloons.
  const helium = { at: 0, start() { if (ctx.units?.deaths) ctx.units.deaths.path = unit => balloon(unit, ctx); },
    stop() { if (ctx.units?.deaths) ctx.units.deaths.path = null; },
    update(dt, frame, on) {
      const mesh = piece('balloon');
      mesh?.begin();
      if (mesh && on) for (const u of living) {
        if (!(u.scale < 0.95) || !u.visible || u.dist > 150) continue;
        // It trails behind whoever runs with it.
        const sway = time * 2.3 + u.seed * 40, size = 0.75 + u.def.radius * 0.8;
        mesh.put(u.x, u.y + u.def.height * 0.96, u.z, u.yaw, size, 1, Math.min(0.75, u.speed * 0.11) + 0.09 * Math.sin(sway), 0.13 * Math.sin(sway * 0.7 + 1));
      }
      mesh?.end();
      if (!on || (this.at -= dt) > 0) return on;
      this.at = 0.35 + Math.random() * 0.7;
      let pick = null, n = 0;
      for (const u of living) if (u.scale < 0.95 && u.visible && u.dist < 45 && Math.random() * ++n < 1) pick = u;
      if (pick) ctx.sound?.('litanySqueak', [pick.x, pick.y + 0.6, pick.z], { cat: 'unit', gain: 0.4, ref: 6, max: 50, priority: 0.4 });
      return on;
    } };

  // GIANTS' MASS: fx/titan-weight.js shakes the ground under them and audio/profiles.js lowers their voices; now and then one speaks.
  const giants = { at: 4, update(dt, frame, on) {
    if (!on || (this.at -= dt) > 0) return on;
    this.at = 5 + Math.random() * 5;
    let near = null;
    for (const u of living) if (u.scale >= 1.6 && u.dist < (near?.dist ?? 90)) near = u;
    if (near) ctx.sound?.('litanyGiant', [near.x, near.y + near.def.height, near.z], { cat: 'boss', gain: 0.7, ref: 14, max: 150, priority: 0.8 });
    return on;
  } };

  // MARTYRDOM: candles on every head.
  const martyrdom = { at: 0, update(dt, frame, on) {
    const mesh = piece('candle'), lights = glow();
    if (!mesh) return on;
    mesh.begin();
    let near = null;
    if (on) for (const u of living) {
      if (!u.visible || u.dist > 170) continue;
      const def = u.def, size = 1.15 + def.radius * 1.1, y = u.y + def.height + 0.02, flicker = 0.8 + 0.14 * Math.sin(time * 13 + u.seed * 50) + 0.06 * Math.sin(time * 31 + u.seed * 90);
      // Far away the candles are nothing; the fire has to carry.
      if (u.dist < 70) mesh.put(u.x, y, u.z, u.yaw + u.seed, size, flicker);
      const hot = 0.95 * flicker * (1 + 0.35 * Math.sin(time * 5 + u.seed * 9));
      lights?.add(u.x, y + 0.36 * size, u.z, 0.95 + def.radius + u.dist * 0.008, FLAME, hot);
      if (u.dist < (near?.dist ?? 9)) near = u;
    }
    mesh.end();
    if (near && (this.at -= dt) <= 0) { this.at = 0.5 + Math.random() * 0.5; ctx.sound?.('litanyFuse', [near.x, near.y + near.def.height, near.z], { cat: 'unit', gain: 0.5, ref: 3, max: 14, priority: 0.7 }); }
    return on;
  } };

  // VIGIL: nothing but eyes, and they are looking at you or they are not.
  const vigil = { update(dt, frame, on) {
    const lights = glow(), eye = eyeOf(frame), k = ctx.veil?.amount ?? (on ? 1 : 0);
    // The eyes go out as the light comes back.
    if (!lights || !eye || k < 0.02) return on;
    for (const u of living) {
      if (!u.visible) continue;
      const def = u.def, yaw = u.yaw + (u.aimYaw || 0) * 0.8, fx = -Math.sin(yaw), fz = -Math.cos(yaw);
      const dx = eye.x - u.x, dz = eye.z - u.z, d = Math.hypot(dx, dz) || 1, facing = (fx * dx + fz * dz) / d;
      if (facing < -0.15) continue;
      // They blink. Not together.
      const blink = Math.sin(time * 0.9 + u.seed * 40) > 0.985 ? 0.1 : 1, look = (0.18 + 0.82 * clamp01(facing)) * blink * k;
      const apart = Math.max(0.07, def.radius * 0.2), y = u.y + def.height * 0.87, r = def.radius * 0.75, size = 0.16 + def.radius * 0.2;
      for (const side of EYES) lights.add(u.x + fx * r - fz * side * apart, y, u.z + fz * r + fx * side * apart, size, EMBER, look);
    }
    return true;
  } };

  // THE HOUR: the bell in the clouds.
  const hour = { shown: 0, x: 0, y: 0, z: 0, set: false, update(dt, frame, on) {
    const def = litanyDef('hour'), p = state?.x?.litany?.p, t = state?.x?.litany?.t;
    if (on && Array.isArray(p)) {
      // The front has moved and the bell with it: over there, down from the clouds again.
      if (!this.set || Math.abs(this.x - p[0]) + Math.abs(this.z - p[2]) > 1) { this.shown = 0; [this.x, this.y, this.z] = p; this.set = true; }
    }
    this.shown = clamp01(this.shown + dt / (on ? 4 : -2.5));
    if (!this.set) return on;
    const left = on && Number.isFinite(t) && Number.isFinite(frame.serverTime) ? t - frame.serverTime : Infinity;
    // Clapper and bell meet at the stroke: the swing is a function of the server's clock alone.
    const wind = left < def.swingMs ? smooth(1 - left / def.swingMs) : 0, since = def.everyMs - left;
    const rest = since >= 0 && since < 9000 ? Math.exp(-since / 2600) : 0, k = Math.max(wind, rest);
    const phase = (rest > wind ? since : -left) / 1000 * Math.PI / 0.95, swing = 0.5 * k * Math.cos(phase);
    const drop = (1 - smooth(this.shown)) * 46, scale = 1.25, top = this.y + BELL.drop * scale + drop, hot = 1 + 2.2 * rest + 0.8 * wind;
    const bell = piece('bell'), clapper = piece('clapper'), link = piece('link');
    if (bell) {
      bell.begin(); clapper.begin(); link.begin();
      if (this.shown > 0) {
        // It swings across the lane, so that the whole trench sees it go.
        bell.put(this.x, top, this.z, 0, scale, hot, swing);
        clapper.put(this.x, top, this.z, 0, scale, hot, -swing * 0.72);
        for (let i = 0; i < LINKS; i++) link.put(this.x, top + 0.75 + i * LINK, this.z, i % 2 ? Math.PI / 2 : 0, 1.05);
      }
      bell.end(); clapper.end(); link.end();
    }
    const lights = glow();
    if (lights && this.shown > 0) lights.add(this.x, top - 9.4 * scale, this.z, 5 + 5 * rest, FLAME, (0.25 + 0.5 * wind + 1.4 * rest) * this.shown);
    if (lights && on) for (const u of living) if (acts(u) && u.visible) lights.add(u.x, u.y + u.def.height * 0.6, u.z, 0.7 + u.def.radius * 0.9, FLAME, 0.75 + 0.2 * Math.sin(time * 9 + u.seed * 30));
    if (this.shown <= 0 && !on) this.set = false;
    return on || this.shown > 0;
  } };

  // PROCESSION: the banner in front, everybody in step behind it, and a drum.
  const fallen = [], carried = new Map();
  const procession = { march: 0, beat: 0, n: 0, update(dt, frame, on) {
    const def = litanyDef('procession'), pole = piece('pole'), cloth = piece('cloth'), lights = glow();
    this.march += def.pace * dt;
    let head = null;
    for (const u of living) {
      if (on && acts(u)) { u.step = this.march; if (u.speed > 1 && u.dist < (head?.dist ?? 130)) head = u; }
      else if (u.step != null) u.step = null;
    }
    if (!pole) return on;
    pole.begin(); cloth.begin();
    if (on) for (const n of state?.x?.litany?.b ?? []) {
      const u = ctx.units?.get?.(n);
      if (!u?.present || u.die || !(u.hp > 0)) continue;
      const c = Math.cos(u.yaw), s = Math.sin(u.yaw), r = u.def.radius + 0.12;
      let up = carried.get(n);
      if (!up) carried.set(n, up = { k: 0 });
      up.k = Math.min(1, up.k + dt / 0.7);
      const pitch = (1 - smooth(up.k)) * 1.3 - 0.05, roll = 0.045 * Math.sin(this.march * 2.05);
      const x = u.x + c * r, z = u.z - s * r, y = u.y + 0.1 + 0.05 * Math.abs(Math.sin(this.march * 2.05));
      pole.put(x, y, z, u.yaw, 1, 1, pitch, roll);
      cloth.put(x, y, z, u.yaw, 1, 1, pitch, roll);
      lights?.add(x + s * pitch * POLE.lamp * 0.9, y + POLE.lamp * Math.cos(pitch), z + c * pitch * POLE.lamp * 0.9, 1.5, FLAME, 0.9 * up.k);
      up.x = x; up.y = u.y; up.z = z; up.yaw = u.yaw; up.at = time;
    }
    for (const [n, up] of carried) if (up.at !== time) {
      carried.delete(n);
      // Whoever carried it is gone: it comes down where it stood.
      if (up.x !== undefined && fallen.length < BANNERS) fallen.push({ ...up, t: 0 });
    }
    for (let i = fallen.length - 1; i >= 0; i--) {
      const f = fallen[i];
      f.t += dt;
      if (f.t > 5) { fallen.splice(i, 1); continue; }
      const k = Math.min(1, f.t / 1.1), pitch = -1.5 * k * k * (1 + 0.06 * Math.sin(Math.min(1, Math.max(0, f.t - 1.1) * 3) * Math.PI)), sink = Math.max(0, f.t - 3.6) * 0.5;
      pole.put(f.x, f.y + 0.12 - sink, f.z, f.yaw, 1, 0.3, pitch);
      cloth.put(f.x, f.y + 0.12 - sink, f.z, f.yaw, 1, 0.3, pitch);
    }
    if (cloth.count) waveCloth(cloth.geometry, time);
    pole.end(); cloth.end();
    this.beat += dt * def.tempo;
    if (this.beat >= 1) {
      this.beat %= 1;
      if (head) ctx.sound?.('litanyStep', [head.x, head.y, head.z], { args: [this.n++ % 2 === 0], cat: 'boss', gain: 0.8, ref: 16, max: 150, priority: 0.75 });
    }
    return on || fallen.length > 0;
  }, start() { fallen.length = 0; carried.clear(); } };

  // HOLY OIL: pools with the colours of oil, everything else shines (ctx.veil.wet).
  const oil = { down: new Set(), update(dt, frame, on) {
    slicks ??= ctx.root ? new Slicks(ctx.root, ctx) : null;
    slicks?.update(dt, on, eyeOf(frame), ctx.scene?.getObjectByName?.('hemi'));
    for (const u of living) {
      const lies = on && acts(u);
      if (lies === this.down.has(u.n)) continue;
      if (!lies) { this.down.delete(u.n); continue; }
      this.down.add(u.n);
      if (u.dist < 60) ctx.sound?.('litanySlip', [u.x, u.y + 0.4, u.z], { args: [u.def.radius * 2.2], cat: 'step', gain: 0.6, ref: 7, max: 60, priority: 0.6 });
    }
    if (this.down.size > 160) this.down.clear();
    return on || !!slicks?.mesh.visible;
  }, start() { this.down.clear(); } };

  const acting = { gravity, helium, giants, martyrdom, vigil, hour, procession, oil };
  /** The acts that are drawn: the one in force and the ones that still fade. */
  const running = new Set();

  function set(next) {
    if (next === id) return;
    if (id) { acting[id].stop?.(); straighten(ctx.units?.units.values() ?? []); }
    id = next;
    if (id) { acting[id].start?.(); running.add(id); }
    const veil = ctx.veil, look = LOOKS[id];
    if (veil) {
      if (look) Object.assign(veil, { to: look.to, hush: look.hush, shade: look.shade, tint: look.tint, seconds: look.seconds, look: looks[id] ??= weatherLook(look.preset) });
      else veil.look = null;
      veil.wet = look?.wet ?? 0;
    }
  }

  /** What the chip says now. */
  function view(frame) {
    if (done) return { key: 'done', tone: 'done', label: 'SUNG OUT', name: litanyDef(done.id).name, word: 'SUPPLY', extra: done.supply > 0 ? `+${done.supply}` : '', rule: '' };
    const now = state?.x?.litany, def = now && litanyDef(now.id);
    if (!def || state.phase === 'victory' || state.phase === 'defeat') return null;
    if (!now.on) return { key: `next:${def.id}:${now.wave}`, tone: 'next', label: `WAVE ${now.wave}`, name: def.name, extra: '', rule: def.rule };
    // The callout of the wave has named it (hud/model.js), and one sees it. Only the bell of THE HOUR is a number to know.
    let extra = '', word = '', hot = false;
    if (def.id === 'hour' && Number.isFinite(now.t) && Number.isFinite(frame.serverTime)) {
      const left = (now.t - frame.serverTime) / 1000;
      hot = left < def.swingMs / 1000 || left > (def.everyMs - def.kneelMs) / 1000;
      const kneeling = left > (def.everyMs - def.kneelMs) / 1000;
      word = kneeling ? 'THEY KNEEL' : 'THEY KNEEL IN';
      extra = kneeling ? '· SHOOT NOW' : String(Math.max(1, Math.ceil(left)));
    }
    return extra ? { key: `on:${def.id}`, tone: 'on', label: '', name: '', word, extra, hot, rule: '' } : null;
  }

  return {
    onState(next) {
      state = next;
      const now = next?.x?.litany, over = next?.phase === 'victory' || next?.phase === 'defeat';
      wave = now?.wave ?? 0;
      set(now?.on && !over && litanyDef(now.id) ? now.id : null);
      const physics = ctx.player?.physics;
      if (physics) physics.bodyRules = id ? litanyDef(id).body : null;
      if (!next) { done = null; joined = true; }
    },

    update(dt, frame) {
      const step = Math.min(0.1, Math.max(0, dt || 0));
      time = (time + step) % 3600;
      if (done && (done.left -= step) <= 0) done = null;
      if (running.size) {
        living.length = 0;
        for (const unit of ctx.units?.units.values() ?? []) if (unit.present && !unit.die && unit.hp > 0) living.push(unit);
        const pose = POSES[id];
        if (pose) for (const u of living) pose(u, acts(u), step);
        glows?.begin();
        for (const name of running) if (!acting[name].update(step, frame, name === id)) running.delete(name);
        glows?.end();
      }
      stroke?.update(step);

      const say = view(frame);
      chip.render(say);
      if ((say?.key ?? null) !== chipKey) {
        chipKey = say?.key ?? null;
        // Called out with the chip, not over the one before; whoever just joined has missed it.
        if (say?.tone === 'next' && !joined) ctx.sound?.('litanyCall', null, { cat: 'alert', gain: 0.55, priority: 0.95 });
      }
      if (state) joined = false;
    },

    onEvent(entry) {
      const kind = entry?.[0];
      if (typeof kind !== 'string' || !kind.startsWith('x_litany_')) return;
      const [, a, b, c, ms] = entry;
      switch (kind.slice(9)) {
        case 'on': ctx.sound?.('litanyOn', null, { cat: 'alert', gain: 0.6, priority: 0.95 }); break;
        case 'done': {
          const def = LITANIES[a | 0];
          if (!def) break;
          done = { id: def.id, supply: b | 0, left: DONE_S };
          ctx.sound?.('litanyDone', null, { cat: 'alert', gain: 0.55, priority: 0.9 });
          break;
        }
        case 'flare':
          ctx.veil?.flare(a, b, c, ms);
          ctx.sound?.('litanyFlare', [a, b, c], { cat: 'boom', gain: 0.75, ref: 22, max: 260, priority: 0.85 });
          break;
        case 'swing': ctx.sound?.('litanySwing', hour.set ? [hour.x, hour.y + 6, hour.z] : null, { args: [Math.max(0.5, a / 1000)], cat: 'boss', gain: 0.85, ref: 40, max: 420, priority: 0.95 }); break;
        case 'toll': {
          const from = hour.set ? [hour.x, hour.y, hour.z] : null;
          // What the bell is for, twice; by then one knows.
          if (tolls++ < 2) ctx.announce?.({ key: 'litany:toll', tone: 'own', title: 'THE BELL · THEY KNEEL', detail: 'EVERY WEAK POINT IS OPEN · SHOOT NOW', ms: litanyDef('hour').kneelMs, priority: 4 });
          ctx.sound?.('litanyToll', from, { cat: 'boss', gain: 1, ref: 60, max: 600, priority: 1 });
          if (!from) break;
          stroke ??= ctx.root ? new Stroke(ctx.root) : null;
          stroke?.fire(hour.x, ctx.groundAt(hour.x, hour.y, hour.z), hour.z);
          ctx.fx?.shake(0.42);
          break;
        }
        case 'halt':
          at[0] = a; at[1] = b + 0.3; at[2] = c;
          ctx.fx?.emit('dust', at, { count: 8, scale: 1.3 });
          ctx.sound?.('litanyHalt', [a, b + 1, c], { cat: 'boss', gain: 0.9, ref: 20, max: 200, priority: 0.95 });
          break;
        case 'break': ctx.sound?.('litanyBreak', [a, b + 1, c], { cat: 'boss', gain: 1, ref: 24, max: 240, priority: 0.95 }); break;
        default: break;
      }
    },

    warm() {
      for (const name of Object.keys(make)) piece(name);
      glow();
      if (!ctx.root) return;
      slicks ??= new Slicks(ctx.root, ctx);
      stroke ??= new Stroke(ctx.root);
    },

    /** Diagnostics for captures. */
    debugState: () => ({ id, wave, running: [...running] }),

    dispose() {
      set(null);
      const physics = ctx.player?.physics;
      if (physics) physics.bodyRules = null;
      chip.dispose();
      glows?.dispose(); slicks?.dispose(); stroke?.dispose();
      for (const p of Object.values(pieces)) p?.dispose();
    },
  };
}

const EYES = [-1, 1];
const FLAME = { r: 1.7, g: 0.78, b: 0.2 };
const EMBER = { r: 2.4, g: 0.72, b: 0.1 };
