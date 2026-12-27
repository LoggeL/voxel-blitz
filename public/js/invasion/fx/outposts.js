/**
 * Choir fabricators. The server owns the voxel building (fabricatorCells(): 9 x 9 plinth, 7 x 7 kiln with its mouth
 * toward -X, pipe stacks up to 9 m), its health and its defence. This module keeps what is drawn of them:
 *   fabricator/building.js   the superstructure and the beacon that shows from the line where to push
 *   fabricator/dome.js       shield dome, pylon power, point-defence shots
 *   fabricator/collapse.js   the staged explosion
 *   fabricator/wreck.js      the ruin that stays as a landmark
 *   fabricator/markers.js    the objective markers
 * and here: which of them stand, and the smoke, sparks and fire that grow with the damage.
 *
 *   ['outpost', id, line, side, hp01, x, y, z]   on change and every 2 s; x y z = base centre
 *   ['outpost_down', id, x, y, z, corner]        blown up; corner = the one its wreck keeps (fabricator/wreck.js)
 *   op_shield, op_dome, op_pd                    see fabricator/dome.js
 *   outpost_wreck                                see fabricator/wreck.js
 * An outpost whose keyframes stop without an outpost_down (match reset) fades out silently.
 */
import * as THREE from '../../vendor/three.module.js';
import { AMBER, BEAM_H, HALO_Y, HOT, PIPES, VENTS, VIOLET, createAssets, createBuilding, releaseBuilding } from './fabricator/building.js';
import { createCollapses } from './fabricator/collapse.js';
import { createDefenceFx } from './fabricator/dome.js';
import { createMarkers, engineText, shieldText } from './fabricator/markers.js';
import { createWrecks } from './fabricator/wreck.js';
import { viewport } from '../../ui/viewport.js';
import { isFalke } from '../../../../shared/invasion/flight.js';

export const OUTPOST_FX_CAPS = Object.freeze({
  outposts: 12, collapses: 6, markers: 5,
  /** Particles only within `range` of the camera, the detailed meshes within `detail`. */
  range: 300, detail: 560,
});
const CAPS = OUTPOST_FX_CAPS;

const STALE_S = 7, FADE_S = 0.9, TOMB_S = 8, RISE_S = 1.2, MARK_Y = 25, MARK_DOWN_S = 2.6;

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const lerp = (a, b, t) => a + (b - a) * t;

export function create(ctx) {
  const random = ctx.random ?? Math.random;
  const group = new THREE.Group();
  group.name = 'invasion-outposts';
  ctx.root?.add(group);
  const shadows = ctx.app?.worldview?.dynamicShadows;
  shadows?.addCasterRoot(group);
  /** key -> standing outpost */
  const views = new Map();
  /** key -> { x, z, until }: keyframes still in flight must not raise what just blew up */
  const tombs = new Map();
  let assets = null, markers = null, clock = 0;
  const entries = [], point = [0, 0, 0];

  const eyeDistance = (x, y, z) => {
    const eye = ctx.camera?.position;
    return eye ? Math.hypot(eye.x - x, eye.y - y, eye.z - z) : 0;
  };
  const at = (o, local) => {
    point[0] = o.x + local[0]; point[1] = o.y + local[1]; point[2] = o.z + local[2];
    return point;
  };
  const pick = list => list[Math.floor(random() * list.length) % list.length];
  const emit = (kind, x, y, z, count, scale) => ctx.fx?.emit?.(kind, [x, y, z], { count, scale });

  const wrecks = createWrecks({ ctx, group, eye: eyeDistance, assets: () => (assets ??= createAssets()) });
  const defence = createDefenceFx({ ctx, parent: group, eye: eyeDistance });
  const collapses = createCollapses({ ctx, group, random, assets: () => (assets ??= createAssets()), eye: eyeDistance, onSettled: c => wrecks.settled(c.key) });

  function createView(key, x, y, z) {
    assets ??= createAssets();
    return Object.assign(createBuilding(assets, group, key, x, y, z), {
      line: 0, side: '', hp: 1, shown: 1, lift: 0, last: clock, age: 0, fade: 0, flash: 0,
      seed: random() * Math.PI * 2, smokeT: random(), sparkT: random(), fireT: random(), columnT: random(), popT: 1.5 });
  }

  function removeView(view) {
    views.delete(view.key);
    defence.remove(view.key);
    releaseBuilding(view);
  }

  /** One damage keyframe that took health: flash and sparks, more at the two break points. */
  function hit(view, before, hp) {
    view.flash = 1;
    if (eyeDistance(view.x, view.y, view.z) > CAPS.range) return;
    const [x, y, z] = at(view, pick(VENTS));
    ctx.fx?.sparks?.(x, y, z, Math.round(clamp(6 + (before - hp) * 160, 6, 42)), { speed: 8, size: 1, life: 0.5 });
    for (const edge of [0.66, 0.33]) {
      if (!(before > edge && hp <= edge)) continue;
      ctx.fx?.explosion?.(x, y + 1, z, edge > 0.5 ? 3.2 : 4.5, 'shell');
      ctx.fx?.shards?.(x, y + 1, z, edge > 0.5 ? 18 : 30, 0.16);
      emit('smoke', view.x, view.y + 7, view.z, 10, 2);
    }
  }

  function smoulder(view, dt) {
    const d = 1 - view.hp;
    if ((view.smokeT -= dt) <= 0) {
      view.smokeT = lerp(2.4, 0.16, d);
      if (d < 0.05) {
        const [px, top, pz] = pick(PIPES);
        emit('exhaust', view.x + px, view.y + top + 0.3, view.z + pz, 2, 1.6);
      } else {
        const [x, y, z] = at(view, pick(VENTS));
        emit('smoke', x, y, z, 1 + Math.round(3 * d), 0.9 + 1.5 * d);
      }
    }
    if (d >= 0.1 && (view.sparkT -= dt) <= 0) {
      view.sparkT = lerp(2.2, 0.18, d) * (0.6 + 0.8 * random());
      const [x, y, z] = at(view, pick(VENTS));
      ctx.fx?.sparks?.(x, y, z, Math.round(4 + 14 * d), { speed: 5 + 5 * d, size: 0.85, life: 0.5 });
    }
    if (d >= 0.4 && (view.fireT -= dt) <= 0) {
      view.fireT = lerp(0.9, 0.16, (d - 0.4) / 0.6);
      const [x, y, z] = at(view, pick(VENTS));
      emit('fire', x, y, z, 2 + Math.round(4 * d), 1 + 1.4 * d);
      emit('ember', x, y + 0.5, z, 2 + Math.round(5 * d), 1.2);
    }
    if (d >= 0.55 && (view.columnT -= dt) <= 0) {
      view.columnT = lerp(1.8, 0.7, (d - 0.55) / 0.45);
      emit('smokeColumn', view.x, view.y + 10, view.z, 2, 1.2 + d);
    }
    if (d >= 0.75 && (view.popT -= dt) <= 0) {
      view.popT = 1.4 + 2.2 * random();
      const [x, y, z] = at(view, pick(VENTS));
      ctx.fx?.explosion?.(x, y, z, 2.2, 'bolt');
    }
  }

  function updateView(view, dt) {
    view.age += dt;
    if (clock - view.last > STALE_S) {
      view.fade += dt / FADE_S;
      if (view.fade >= 1) { removeView(view); return; }
    }
    const alive = 1 - view.fade, d = 1 - view.hp, t = clock + view.seed;
    const dist = eyeDistance(view.x, view.y + HALO_Y, view.z);
    const rise = Math.min(1, view.age / RISE_S);
    view.detail.visible = dist < CAPS.detail;
    view.detail.scale.y = (0.08 + 0.92 * (1 - (1 - rise) ** 3)) * Math.max(0.01, alive);
    view.shown += (view.hp - view.shown) * Math.min(1, dt * 6);
    view.flash = Math.max(0, view.flash - dt * 5);
    const flicker = d > 0.6 ? 0.72 + 0.28 * Math.sin(t * 23) * Math.sin(t * 7.3) : 1;
    view.uniforms.opDamage.value += (d - view.uniforms.opDamage.value) * Math.min(1, dt * 4);
    view.uniforms.opFlash.value = view.flash;
    view.uniforms.opGlow.value = (1.05 + 0.3 * Math.sin(t * 2)) * flicker + view.flash * 0.8;
    view.halo.rotation.y += dt * (0.45 + 1.6 * d);
    view.halo.rotation.z = 0.28 * d * Math.sin(t * 2.7);
    const pulse = Math.sin(t * (2.2 + 4 * d));
    view.coreMat.color.copy(AMBER).lerp(HOT, d).multiplyScalar((1.9 + 0.6 * pulse) * flicker);
    view.core.scale.setScalar(1 + 0.09 * pulse);
    view.glowMat.color.copy(AMBER).lerp(HOT, d * 0.8);
    view.glowMat.opacity = (0.72 + 0.18 * pulse) * flicker * alive;
    view.glow.scale.setScalar(clamp(dist * 0.075, 10, 34));
    view.discMat.opacity = (0.18 + 0.06 * pulse) * alive;
    // The GRAVITY ENGINE hangs over this one: its beacon says so across the map.
    const engine = ctx.state?.x?.litany?.e === view.key;
    view.lift += ((engine ? 1 : 0) - view.lift) * Math.min(1, dt * 1.6);
    view.beamMat.uniforms.color.value.copy(AMBER).lerp(HOT, d * 0.75).lerp(VIOLET, view.lift);
    view.beamMat.uniforms.opacity.value = (0.72 + 0.28 * view.lift) * flicker * alive * rise;
    view.beamMat.uniforms.time.value = t;
    // Keeps a few pixels of width from across the map without becoming a wall up close.
    const radius = clamp(dist * 0.0065, 1.1, 4.2) * (1 + 1.1 * view.lift);
    view.beam.scale.set(radius, BEAM_H, radius);
    if (!view.fade && dist < CAPS.range) smoulder(view, dt);
  }

  const same = (a, x, z) => Math.abs(a.x - x) < 1 && Math.abs(a.z - z) < 1;

  const handlers = {
    outpost([, id, line, side, hp01, x, y, z]) {
      if (![hp01, x, y, z].every(Number.isFinite)) return;
      const key = String(id), tomb = tombs.get(key);
      if (tomb && tomb.until > clock && same(tomb, x, z)) return;
      const hp = clamp(hp01, 0, 1);
      let view = views.get(key);
      if (view && (!same(view, x, z) || Math.abs(view.y - y) >= 1)) { removeView(view); view = null; }
      if (!view) {
        if (views.size >= CAPS.outposts) {
          let oldest = null;
          for (const v of views.values()) if (!oldest || v.last < oldest.last) oldest = v;
          removeView(oldest);
        }
        view = createView(key, x, y, z);
        view.hp = view.shown = hp;
        view.uniforms.opDamage.value = 1 - hp;
        views.set(key, view);
      } else if (hp < view.hp - 0.004) {
        hit(view, view.hp, hp);
      }
      view.hp = hp;
      view.line = line;
      view.side = side;
      view.last = clock;
      view.fade = 0;
    },
    outpost_down([, id, x, y, z, corner]) {
      if (![x, y, z].every(Number.isFinite)) return;
      const key = String(id), tomb = tombs.get(key);
      if (tomb && tomb.until > clock && same(tomb, x, z)) return;
      tombs.set(key, { x, y, z, at: clock, until: clock + TOMB_S });
      const view = views.get(key) ?? null;
      views.delete(key);
      defence.remove(key);
      collapses.start(key, x, y, z, view, corner);
    },
    op_shield([, id, charge, feeding, built, state, backAt]) {
      const view = views.get(String(id));
      if (view) defence.shield(view.key, view.x, view.y, view.z, charge, feeding, built, state, backAt);
    },
    outpost_wreck([, id, line, side, x, y, z, corner]) {
      if (![x, y, z].every(Number.isFinite)) return;
      const key = String(id);
      wrecks.report(key, line, side, x, y, z, corner, collapses.busy(key));
    },
  };

  function updateMarkers() {
    entries.length = 0;
    const state = ctx.state, camera = ctx.camera;
    const over = state?.phase === 'victory' || state?.phase === 'defeat';
    const jet = ctx.app?.vehicleController?.vehicle;
    const flying = isFalke(jet);
    // Keep the seeker clear. Distant outposts line up on the same pixel
    // from the Keep, hiding the aircraft behind three overlapping labels.
    if (camera && !over && ctx.root?.visible !== false && !(flying && jet.sel?.driver === 1)) {
      const now = ctx.serverTime?.();
      for (const v of views.values()) {
        if (v.fade) continue;
        const d = eyeDistance(v.x, v.y, v.z);
        if (flying && d > 380) continue;
        entries.push({ key: v.key, x: v.x, y: v.y + MARK_Y, z: v.z, hp: v.shown, side: v.side,
          dim: Number.isFinite(state?.front) && v.line !== state.front, down: false, fade: 1, shield: shieldText(defence.get(v.key), now), engine: engineText(state, v.key),
          d });
      }
      entries.sort((a, b) => (a.dim - b.dim) || (a.d - b.d));
      if (entries.length > CAPS.markers) entries.length = CAPS.markers;
      // What is already down at the front, faint: a bearing, not a task.
      for (const w of wrecks.wrecks.values()) {
        if (w.line === state?.front && w.ready) entries.push({ key: `wreck:${w.key}`, x: w.x, y: w.y + 13, z: w.z, side: w.side, wreck: true, fade: 0.5 });
      }
      for (const [key, tomb] of tombs) {
        const age = clock - tomb.at;
        if (age < MARK_DOWN_S && entries.length < CAPS.markers + CAPS.collapses && !views.has(key)) {
          entries.push({ key, x: tomb.x, y: tomb.y + MARK_Y, z: tomb.z, down: true, fade: Math.min(1, (MARK_DOWN_S - age) * 2) });
        }
      }
    }
    if (!markers) {
      if (!entries.length) return;
      const doc = ctx.document ?? globalThis.document;
      if (!doc?.body) return;
      markers = createMarkers(doc);
    }
    markers.update(entries, camera, viewport.innerWidth || 1280, viewport.innerHeight || 720, flying);
  }

  /** A fabricator kept for its programs. */
  let sample = null;

  return {
    warm(target) {
      assets ??= createAssets();
      sample = createBuilding(assets, target, 'sample', 0, 0, 0);
      collapses.warm(target);
      wrecks.warm();
    },
    /** Diagnostics and tests. */
    outposts: views,
    collapses: collapses.list,
    wrecks: wrecks.wrecks,
    domes: defence.domes,
    get markers() { return markers; },
    /** Fabricators and wrecks of the front line for the minimap (hud/radar.js): [{ x, z, wreck }]. */
    sites() {
      const front = ctx.state?.front, list = [];
      for (const w of wrecks.wrecks.values()) if (w.line === front && w.ready) list.push({ x: w.x, z: w.z, wreck: true });
      for (const v of views.values()) if (v.line === front && !v.fade) list.push({ x: v.x, z: v.z, wreck: false });
      return list;
    },
    update(dt) {
      clock += dt;
      for (const view of views.values()) updateView(view, dt);
      collapses.update(dt);
      wrecks.update(dt);
      defence.update(dt);
      for (const [key, tomb] of tombs) if (tomb.until <= clock) tombs.delete(key);
      updateMarkers();
    },
    onEvent(entry) {
      const handler = handlers[entry[0]];
      if (handler) handler(entry);
      else defence.onEvent(entry);
    },
    dispose() {
      for (const view of [...views.values()]) removeView(view);
      if (sample) releaseBuilding(sample);
      collapses.dispose();
      wrecks.dispose();
      defence.dispose();
      tombs.clear();
      markers?.dispose();
      markers = null;
      shadows?.removeCasterRoot(group);
      group.parent?.remove(group);
      if (!assets) return;
      assets.texture.dispose();
      for (const geometry of Object.values(assets.geometry)) geometry.dispose();
      assets = null;
    },
  };
}
