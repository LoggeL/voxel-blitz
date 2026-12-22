/**
 * airship, client side: everything about the EVENSONG that is not its body (units/models/evensong.js): the two
 * searchlights and their pools, bells in the rack and on their way down, the singers' cables, leaks and fires, the
 * shadow and the strip it comes down on, the end of the hull and the ribs that stay, banners and sound.
 * Rows and state: shared/invasion/extras/airship.js. Meshes: ground.js, props.js.
 */
import * as THREE from '../../../vendor/three.module.js';
import { AIRSHIP, CELLS, CELL_EDGES, HULL, PARTS, PHASE, hullRadius } from '../../../../../shared/invasion/extras/airship.js';
import { CORRUGATED_STEEL } from '../../../../../shared/world/blocks.js';
import { UNIT_STATE } from '../../../../../shared/invasion/wire.js';
import { Beams, createGround } from './ground.js';
import { createHulk, createProps } from './props.js';

const NAME = AIRSHIP.name, PI = Math.PI;
const WHITE = [1, 0.9, 0.7], HOT = [1, 0.2, 0.06];
const JET = { color0: [0.92, 0.95, 0.98], color1: [0.8, 0.84, 0.88] }, SOOT = { color0: [0.05, 0.045, 0.04], color1: [0.2, 0.19, 0.18] };
/** Seconds the hull takes to fall in on itself after it has touched down. */
const FOLD_S = AIRSHIP.wreck.afterMs / 1000;
const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));
const clamp01 = x => (x < 0 ? 0 : x > 1 ? 1 : x);
const mix = (a, b, k) => a.map((v, i) => v + (b[i] - v) * k);

export function create(ctx) {
  const group = new THREE.Group();
  group.name = 'invasion-airship';
  ctx.root?.add(group);
  const shadows = ctx.app?.worldview?.dynamicShadows;
  shadows?.addCasterRoot(group);
  const sun = new THREE.Vector3(...(ctx.worldview?.palette?.sunDir ?? [-72, 46, 26])).normalize();
  const groundAt = (x, y, z) => ctx.groundAt(x, y, z);

  let ground = null, beams = null;
  const props = createProps(ctx, group), hulk = createHulk(ctx);
  const lamps = PARTS.lamps.map(() => ({ x: 0, z: 0, held: 0, bright: 0, on: false }));
  let strip = null, music = 0, verse = 0, clock = 0, gave = false, known = false, lit = 0, wisps = 0, flames = 0, coals = 0, lastPhase = 0, groans = 0;
  const _v = new THREE.Vector3(), _m = new THREE.Matrix4(), out = [0, 0, 0];

  ctx.fx?.registerStyle?.('airship_bell', { color: '#ff7a1e', blast: 'shell' });
  ctx.fx?.registerStyle?.('airship_engine', { color: '#ff8a30', blast: 'shell' });
  ctx.fx?.registerStyle?.('airship', { color: '#ff6a1a', blast: 'shell' });
  // Its end is staged here, not by units/deaths.js (`ownWreck` of its definition).
  if (ctx.units) ctx.units.ownWreck = unit => { if (unit.def.id === AIRSHIP.unit && unit.present) hulk.take(unit); };

  const state = () => ctx.state?.x?.airship ?? null;
  const say = (title, detail, tone, more = {}) => ctx.announce?.({ key: `airship:${title}`, title, detail, tone, ms: 3600, priority: 5, ...more });
  const loud = (name, pos, args = [], more = {}) => ctx.sound?.(name, pos, { args, gain: 0.9, ref: 40, max: 420, priority: 3, cat: 'boss', travel: true, ...more });
  const self = () => ctx.self;
  const far = (x, z) => { const eye = ctx.camera?.position; return eye ? Math.hypot(eye.x - x, eye.z - z) : 0; };

  /** The unit on screen, with its part matrices of this frame in type.world. */
  function ship(s) {
    const unit = s?.n !== undefined ? ctx.units?.get(s.n) : null;
    if (!unit?.type || unit.present === false) return null;
    // Off screen it was not posed this frame, but its lamps and bells may well be seen.
    if (!unit.visible) ctx.units.partPoint(unit.n, 'bow', [0, 0, 0], out);
    return unit;
  }
  const lost = (unit, id) => { const bit = unit.type.zoneBits.get(id); return bit !== undefined && (unit.parts >> bit & 1) === 1; };
  const world = (unit, part) => unit.type.world[unit.type.index.get(part)];
  const point = (unit, part, x, y, z) => { _v.set(x, y, z).applyMatrix4(world(unit, part)); return [_v.x, _v.y, _v.z]; };
  const piece = z => (z < CELL_EDGES[2] ? 'bow' : z < CELL_EDGES[3] ? 'middle' : 'stern');
  /** Somewhere on the skin of a cell, more often on its upper half. */
  function onSkin(unit, cell, off = 0) {
    const z = CELL_EDGES[cell] + Math.random() * (CELL_EDGES[cell + 1] - CELL_EDGES[cell]), a = -0.5 + Math.random() * (PI + 1), r = hullRadius(z) + off;
    return point(unit, piece(z), Math.cos(a) * r, HULL.axis + Math.sin(a) * r, z);
  }

  // ---- light --------------------------------------------------------------------------------------------

  function drawLamps(dt, unit, s, level) {
    beams ??= new Beams(group);
    const row = s?.l, aim = unit.data.lamp ??= [{ yaw: 0, pitch: -0.8 }, { yaw: 0, pitch: -0.8 }];
    beams.begin();
    PARTS.lamps.forEach((part, i) => {
      const l = lamps[i], on = !!row && row[i * 3 + 2] >= 0 && !lost(unit, part.id);
      if (on) {
        const x = row[i * 3], z = row[i * 3 + 1], k = l.on ? 1 - Math.exp(-dt * 9) : 1;
        l.x += (x - l.x) * k; l.z += (z - l.z) * k;
        l.held += (row[i * 3 + 2] / 100 - l.held) * Math.min(1, dt * 10);
        l.on = true;
      }
      l.bright = clamp01(l.bright + (on ? dt * 2.5 : -dt * 6));
      if (!l.on) return;
      if (l.bright <= 0) { l.on = false; l.held = 0; return; }
      const from = point(unit, part.id, part.x, part.y, part.z - 0.72), y = groundAt(l.x, level + 14, l.z);
      const dx = l.x - from[0], dz = l.z - from[2];
      aim[i].yaw = wrap(Math.atan2(-dx, -dz) - unit.yaw);
      aim[i].pitch = Math.atan2(y - from[1], Math.hypot(dx, dz));
      // It flutters like an arc lamp, and turns from white to red the longer it holds somebody.
      l.tone = mix(WHITE, HOT, clamp01(l.held * 1.2));
      const flutter = l.bright * (0.93 + 0.07 * Math.sin(clock * 31 + i * 2) * Math.sin(clock * 12.7));
      beams.add(from, [l.x, y, l.z], AIRSHIP.lamp.radius, l.tone, 0.34 * flutter * (1 + l.held));
      l.shine = flutter;
    });
    beams.end();
    ground.light(lamps.map(l => (l.on ? { x: l.x, z: l.z, bright: l.shine ?? 0, tone: l.tone ?? WHITE, held: l.held } : null)), level);
    unit.data.dark = !row;
  }

  function lampsOff() {
    for (const l of lamps) { l.on = false; l.bright = l.held = 0; }
    if (beams?.mesh.visible) { beams.begin(); beams.end(); }
    if (ground?.pools.mesh.visible) ground.light(null, 0);
  }

  // ---- gas, fire, engines ------------------------------------------------------------------------------

  function drawGas(dt, unit, s) {
    const d = unit.data, sink = s.p === PHASE.SINK, near = far(unit.x, unit.z) < 320;
    d.burning = s.f ?? 0;
    // Without current neither engine nor lamp nor rack does anything.
    d.still = s.p !== PHASE.LEAVE && !s.l && !sink && Math.abs(unit.speed) < 1.6 && s.p === PHASE.RUN;
    if (!near) return;
    wisps -= dt; flames -= dt;
    if (wisps <= 0) {
      wisps = 0.07;
      for (let i = 0; i < CELLS; i++) {
        if (!((s.k ?? 0) >> i & 1)) continue;
        // Always out of the same two holes.
        for (const side of [-1, 1]) {
          const z = (CELL_EDGES[i] + CELL_EDGES[i + 1]) / 2 + side * 2.6, a = PI / 2 - side * (0.75 + 0.3 * (i % 2)), r = hullRadius(z), p = piece(z);
          const at = point(unit, p, Math.cos(a) * r, HULL.axis + Math.sin(a) * r, z), to = point(unit, p, Math.cos(a) * (r + 1), HULL.axis + Math.sin(a) * (r + 1), z);
          ctx.fx.emit('exhaust', at, { count: 2, scale: 2.6, speed: 5, spread: 0.16, dir: [to[0] - at[0], to[1] - at[1], to[2] - at[2]], alpha: 1.5, ...JET });
        }
      }
      for (const e of PARTS.engines) if (lost(unit, e.id) && Math.random() < 0.5) {
        const at = point(unit, piece(e.z), e.x * 0.94, e.y, e.z);
        ctx.fx.emit('smoke', at, { count: 1, scale: 1.5, ...SOOT });
        if (Math.random() < 0.6) ctx.fx.emit('fire', at, { count: 2, scale: 1.4, jitter: 0.8 });
      }
      if (lost(unit, 'gondola') && Math.random() < 0.4) ctx.fx.emit('smoke', point(unit, 'bow', 0, 4.4, PARTS.gondola.z), { count: 1, scale: 1.6, ...SOOT });
    }
    // In the fall it eats its way along from the cells that burned already.
    let mask = s.f ?? 0;
    if (sink) {
      let from = mask;
      for (let i = 0; i < CELLS; i++) if (lost(unit, `cell${i + 1}`)) from |= 1 << i;
      const reach = Math.floor((strip ? strip.t / strip.life : 0.5) * 4.4);
      for (let i = 0; i < CELLS; i++) for (let j = 0; j < CELLS; j++) if ((from || 4) >> j & 1 && Math.abs(i - j) <= reach) mask |= 1 << i;
      d.burning = mask;
    }
    // The skin chars before it is gone.
    const burn = unit.burn ??= new Float32Array(unit.type.parts.length);
    for (let i = 0; i < CELLS; i++) if (mask >> i & 1) { const part = unit.type.index.get(`cell${i + 1}`); burn[part] = Math.min(1.5, burn[part] + dt * 0.26); }
    if (flames > 0 || !mask) return;
    flames = 0.05;
    for (let i = 0; i < CELLS; i++) {
      if (!(mask >> i & 1)) continue;
      const at = onSkin(unit, i, 0.4), v = [(unit.vx || 0) * 0.5, 2 + (unit.vy || 0) * 0.5, (unit.vz || 0) * 0.5];
      // Black smoke behind it, or nothing of the fire would show against a bright sky.
      ctx.fx.emit('smoke', [at[0], at[1] + 2, at[2]], { count: 1, scale: 4.2, life: 1.1, speed: 2.2, velocity: v, ...SOOT, alpha: 1.2 });
      // Many small tongues: a large one of these is only a glowing ball.
      ctx.fx.emit('fire', at, { count: 7, scale: 4, jitter: 3.4, life: 1.5, speed: 2.6, alpha: 0.7, velocity: v });
      ctx.fx.emit('fire', onSkin(unit, i, 0.2), { count: 5, scale: 2.8, jitter: 2.2, life: 1.3, speed: 2, alpha: 0.7, velocity: v });
      if (Math.random() < 0.7) ctx.fx.emit('ember', at, { count: 3, scale: 2.4, jitter: 3, velocity: v });
    }
  }

  // ---- music -------------------------------------------------------------------------------------------

  /** It plays as long as it flies: a verse after the other, flatter with every cell that leaks. */
  function play(dt, unit, s) {
    if (s.p === PHASE.SINK || s.p === PHASE.LEAVE) return;
    music -= dt;
    if (music > 0) return;
    let holes = 0;
    for (let i = 0; i < CELLS; i++) if ((((s.k ?? 0) | (s.f ?? 0)) >> i & 1) || lost(unit, `cell${i + 1}`)) holes++;
    music = 7.6;
    loud('airshipVerse', [unit.x, unit.y + 6, unit.z], [verse++, holes / CELLS], { gain: 0.62, rolloff: 0.75 });
  }

  // ---- events ------------------------------------------------------------------------------------------

  const handlers = {
    x_airship_come() {
      verse = 0; music = 0.3; known = true;
      say(NAME, 'ORGAN AIRSHIP ABOVE THE FORGE', 'danger', {target: shipTarget() });
    },
    x_airship_out() { const u = ship(state()); if (u) loud('airshipPostlude', [u.x, u.y + 6, u.z], [], { gain: 0.8, rolloff: 0.7 }); music = 99; },
    x_airship_rack([, open]) {
      const u = ship(state());
      if (u) loud('airshipShutters', point(u, 'rack', 0, 4, PARTS.rack.z), [!!open], { gain: 0.6, ref: 26, max: 180, cat: 'structure' });
    },
    x_airship_bell([, slot, x, y, z, ms]) {
      if (![x, y, z, ms].every(Number.isFinite) || !PARTS.bells[slot]) return;
      const u = ship(state()), [bx, bz] = PARTS.bells[slot];
      props.drop(slot, u ? point(u, lost(u, 'rack') ? 'stern' : 'rack', bx, PARTS.bellY, bz) : [x, y + 30, z], x, y, z, ms);
      ctx.sound?.('airshipFall', [x, y + 8, z], { args: [ms / 1000], gain: 0.75, ref: 14, max: 130, priority: 3, cat: 'whistle', travel: false });
      ctx.sound?.('airshipDong', [x, y + 1, z], { args: [slot], gain: 1, ref: 20, max: 260, priority: 3, cat: 'boom', delay: ms / 1000 });
    },
    x_airship_inside([, id]) {
      const p = ctx.players?.find?.(row => String(row.id) === String(id)) ?? null, me = String(id) === String(ctx.selfId);
      const at = me ? self() : p;
      if (at) props.over(at.x, at.z);
      if (!me) return;
      say('INSIDE THE BELL', 'EXACTLY IN THE MIDDLE · NOT A SCRATCH', 'own', { ms: 3200, priority: 6 });
      ctx.sound?.('airshipInside', null, { gain: 0.9, priority: 5, cat: 'alert' });
      ctx.fx?.shake?.(0.9);
    },
    x_airship_cook([, bells]) {
      const u = ship(state());
      if (!u) return;
      const at = point(u, 'stern', 0, 4, PARTS.rack.z);
      loud('airshipPeal', at, [bells], { cat: 'boom' });
      ctx.fx?.shards?.(...at, 60, 0.4);
      ctx.fx?.emit?.('ember', at, { count: 60, scale: 3, jitter: 4 });
    },
    x_airship_mark([, id]) {
      if (String(id) !== String(ctx.selfId)) return;
      say('THE LIGHT HAS YOU', 'GUNS ARE LAID ON YOU · KEEP MOVING', 'danger', { priority: 6, ms: 3200 });
      ctx.sound?.('airshipMark', null, { gain: 0.6, priority: 5, cat: 'alert' });
    },
    x_airship_ropes([, list]) {
      if (!Array.isArray(list)) return;
      props.ropes(list);
      const u = ship(state());
      if (u) loud('airshipWinch', point(u, 'gondola', 0, 2, PARTS.gondola.z), [], { gain: 0.6, ref: 20, max: 140, cat: 'structure' });
    },
    x_airship_snap() {
      props.snap();
      const u = ship(state());
      if (u) loud('airshipSnap', [u.x, u.y, u.z], [], { ref: 24, max: 200, cat: 'structure' });
    },
    x_airship_leak([, cell]) { const u = ship(state()); if (u) loud('airshipLeak', cellPoint(u, cell), [], { gain: 0.5, ref: 24, max: 180, cat: 'structure' }); },
    x_airship_fire([, cell]) {
      const u = ship(state());
      if (!u || !(cell >= 0 && cell < CELLS)) return;
      loud('airshipIgnite', cellPoint(u, cell), [], { cat: 'boom' });
      for (let i = 0; i < 7; i++) ctx.fx?.emit?.('fire', onSkin(u, cell, 1), { count: 14, scale: 4.6, jitter: 3.4, life: 1.5, speed: 3 });
      ctx.fx?.emit?.('ember', cellPoint(u, cell), { count: 50, scale: 3, jitter: 7 });
    },
    x_airship_gone([, cell]) {
      const u = ship(state());
      if (!u) return;
      const at = cellPoint(u, cell);
      loud('airshipGroan', at, [], { gain: 0.8 });
      ctx.fx?.shards?.(...at, 50, 0.45);
      for (let i = 0; i < 4; i++) ctx.fx?.emit?.('fire', onSkin(u, cell, 0), { count: 12, scale: 4.4, jitter: 3.4, life: 1.6, speed: 3 });
    },
    x_airship_down([, joint, x, z, yaw, ms, by]) {
      if (![x, z, yaw, ms].every(Number.isFinite)) return;
      strip = { x, z, yaw: yaw / 128 * PI, t: 0, life: Math.max(1, ms / 1000), joint, broke: false };
      groans = 0;
      const u = ship(state()), name = by ? ctx.players?.find?.(row => String(row.id) === String(by))?.name : null;
      if (u) loud('airshipDying', [u.x, u.y + 6, u.z], [ms / 1000], { gain: 1, ref: 70, rolloff: 0.6, priority: 4 });
      const me = self(), under = me && Math.hypot(me.x - x, me.z - z) < 48;
      say(`${NAME} IS COMING DOWN`, under ? 'CLEAR THE MARKED GROUND' : name ? `BROUGHT DOWN BY ${String(name).toUpperCase()}` : 'STAY OFF THE MARKED GROUND', 'danger',
        {ms: 5200, priority: 6, target: { x, z } });
    },
    x_airship_crash([, x, y, z, yaw, joint, ms]) {
      if (![x, y, z].every(Number.isFinite)) return;
      strip = null;
      const a = yaw / 128 * PI, s = Math.sin(a), c = Math.cos(a);
      loud('airshipCrash', [x, y + 3, z], [ms / 1000], { gain: 1, ref: 60, max: 500, rolloff: 0.6, priority: 5, cat: 'boom' });
      for (let d = -30; d <= 30; d += 5) for (const side of [-1, 1]) {
        const px = x + s * d + c * side * 5, pz = z + c * d - s * side * 5, py = groundAt(px, y + 8, pz);
        ctx.fx?.emit?.('dust', [px, py + 0.3, pz], { count: 7, scale: 3.6, speed: 3.4, dir: [c * side, 0.35, -s * side], spread: 0.6 });
        if (d % 10 === 0) ctx.fx?.shards?.(px, py + 1, pz, 16, 0.4);
      }
      for (let d = -24; d <= 24; d += 8) ctx.fx?.emit?.('smokeColumn', [x + s * d, y + 3, z + c * d], { count: 2, scale: 1.5 });
      for (const d of [-22, 0, 22]) ctx.fx?.shakeAt?.(x + s * d, y, z + c * d, 13);
    },
    x_airship_clear([, x, z]) {
      const w = props.wreck;
      if (w) { loud('airshipGroan', [w.x, w.y + 3, w.z], [], { gain: 0.7, ref: 20, max: 160, cat: 'structure' }); for (const at of w.spots) ctx.fx?.emit?.('dust', at, { count: 3, scale: 1.6 }); }
      props.setWreck(null);
    },
  };
  const cellPoint = (u, cell) => { const z = (CELL_EDGES[cell] + CELL_EDGES[cell + 1]) / 2; return point(u, piece(z), 0, HULL.axis, z); };
  function shipTarget() {
    const u = ctx.units?.get(state()?.n);
    if (u) return { x: u.x, z: u.z };
    const post = ctx.mapMeta?.invasion?.lines?.find(l => l.n === ctx.state?.front)?.post;
    return post ? { x: post.x + 180, z: post.z } : undefined;
  }

  /** The top of the ground under the blocks the server has put there for a rib. */
  function base(x, y, z) {
    let top = groundAt(x, y + 7, z);
    for (let i = 0; i < 2 && ctx.getBlock(Math.floor(x), Math.round(top) - 1, Math.floor(z)) === CORRUGATED_STEEL; i++) top--;
    return top;
  }

  function smoulder(dt) {
    const w = props.wreck;
    if (!w || w.going || !w.spots.length || far(w.x, w.z) > 260) return;
    coals -= dt;
    if (coals > 0) return;
    // High flames while the ground under it burns, coals and smoke from then on.
    const hot = w.t < AIRSHIP.crash.burnMs / 1000;
    coals = hot ? 0.06 : 0.22;
    const at = w.spots[Math.floor(Math.random() * w.spots.length)];
    ctx.fx.emit('fire', at, { count: hot ? 4 : 2, scale: hot ? 3.4 : 1.7, jitter: 1.1, life: 1.4 });
    if (Math.random() < 0.45) ctx.fx.emit('smoke', [at[0], at[1] + 1.4, at[2]], { count: 1, scale: hot ? 2.2 : 1.5, ...SOOT });
    if (Math.random() < 0.16) ctx.fx.emit('smokeColumn', [at[0], at[1] + 1, at[2]], { count: 1, scale: 0.9 });
    if (Math.random() < 0.3) ctx.fx.emit('ember', at, { count: 2, scale: 1.4, jitter: 1.4 });
  }

  return {
    /** Tests and tools. */
    props, hulk, lamps, get ground() { return ground; }, get beams() { return beams; }, get strip() { return strip; }, get group() { return group; },
    warm() {
      ground ??= createGround(group, { getBlock: ctx.getBlock, groundAt, sun });
      beams ??= new Beams(group);
    },
    update(dt) {
      clock = (clock + dt) % 3600;
      const s = state();
      if (!s && !strip && !hulk.on && !props.wreck && !props.falling.length && !props.cables.length) {
        if (gave) { gave = false; lampsOff(); ground?.update(dt, null, null, 0, 0); props.draw(dt); }
        return;
      }
      gave = true;
      ground ??= createGround(group, { getBlock: ctx.getBlock, groundAt, sun });
      const unit = ship(s), post = ctx.mapMeta?.invasion?.lines?.find(l => l.n === ctx.state?.front)?.post, level = post?.y ?? (unit ? unit.y - 26 : 30);
      if (strip) {
        strip.t += dt;
        if (unit && !strip.broke && strip.t / strip.life > AIRSHIP.crash.foldAt) {
          strip.broke = true;
          const z = CELL_EDGES[strip.joint === 1 ? 2 : 3], at = point(unit, 'middle', 0, HULL.axis - 4, z);
          loud('airshipGroan', at, [], { gain: 1, ref: 60 });
          ctx.fx?.explosion?.(...at, 7, 'airship');
          ctx.fx?.shards?.(...at, 90, 0.5);
        }
        if (strip.t > strip.life + 1.5) strip = null;
      }
      // Dusk or not, it is the warning of what hangs over you.
      const sunny = 0.8 + 0.2 * clamp01((ctx.worldview?.sun?.intensity ?? 2) / 2);
      ground.update(dt, unit && unit.state !== UNIT_STATE.DYING ? unit : null, strip ? { x: strip.x, z: strip.z, yaw: strip.yaw, k: Math.min(1, strip.t / strip.life) } : null, level, sunny);
      if (unit) {
        if (!known) { known = true; music = 1; }
        drawLamps(dt, unit, s, level);
        drawGas(dt, unit, s);
        play(dt, unit, s);
      } else lampsOff();
      hulk.draw(dt, FOLD_S);
      props.draw(dt, { rack: unit && !lost(unit, 'rack') ? world(unit, 'rack') : null, left: s?.b ?? 0, open: unit?.data.open ?? 0,
        hooks: unit && props.cables.length ? PARTS.hooks.map(([x, y, z]) => point(unit, lost(unit, 'gondola') ? 'bow' : 'gondola', x, y, z)) : null });
      smoulder(dt);
    },
    onEvent(entry) { if (typeof entry[0] === 'string' && entry[0].startsWith('x_airship_')) handlers[entry[0]]?.(entry); },
    onState() {
      const s = state();
      props.setWreck(s?.w ?? null, base, hulk.on);
      if (!s) known = false;
    },
    dispose() {
      if (ctx.units) ctx.units.ownWreck = null;
      shadows?.removeCasterRoot(group);
      props.dispose(); ground?.dispose(); beams?.dispose();
      group.parent?.remove(group);
    },
  };
}
