// Boss entrances. The first time an ABBOT, a BASILICA, a REFECTORY or the CATHEDRAL appears in a match, the light dips for a
// moment, embers rise where it came in, the ground thumps and the HUD banner names it (ctx.announce).
// Presentation only: no camera moves beyond the shared shake bus, no input capture, nothing sent.
//
// The dip goes through the weather view: while it runs, the view reads darkened copies of its looks,
// recomputed every frame from the originals (this module updates after sky.js and before the view).
import { blendLooks } from '../../engine/conquest-weather-view.js';
import { UNIT_STATE } from '../../../../shared/invasion/wire.js';
import { bossModel } from '../hud/model.js';

export const ENTRANCES = Object.freeze({
  abbot: Object.freeze({ seconds: 3.6, dim: 0.42, embers: 70, thumps: [0, 0.7, 1.4], shake: 0.5, reach: 150 }),
  basilica: Object.freeze({ seconds: 4.6, dim: 0.52, embers: 120, thumps: [0, 0.8, 1.6, 2.4], shake: 0.6, reach: 230 }),
  refectory: Object.freeze({ seconds: 4.8, dim: 0.48, embers: 110, thumps: [0, 0.9, 1.8, 2.7], shake: 0.6, reach: 230 }),
  cathedral: Object.freeze({ seconds: 5.2, dim: 0.58, embers: 150, thumps: [0, 0.9, 1.8, 2.7], shake: 0.68, reach: 260 }),
});

/** A boss that is already on the field in the first moments belongs to a match joined late. */
const JOIN_GRACE_S = 2;
const TYPES = Object.keys(ENTRANCES).length;

const clamp01 = v => Math.max(0, Math.min(1, Number.isFinite(v) ? v : 0));
const smooth = (e0, e1, x) => { const t = clamp01((x - e0) / (e1 - e0)); return t * t * (3 - 2 * t); };

/** How far the light is down (0..spec.dim) `t` seconds into an entrance. */
export function dimAt(spec, t) {
  return spec.dim * smooth(0, 0.45, t) * (1 - smooth(spec.seconds * 0.45, spec.seconds, t));
}

function dimLook(look, d) {
  look.ambient *= 1 - d * 0.7;
  look.sunlight *= 1 - d;
  look.envIntensity *= 1 - d;
  look.exposure *= 1 - d * 0.4;
  look.minSky *= 1 - d * 0.6;
  for (const key of ['skyTop', 'skyHorizon', 'skyMid', 'fog']) look[key].multiplyScalar(1 - d * 0.7);
}

function createDimmer(ctx) {
  let view = null, source = null, own = null;
  function release() {
    if (view) own.forEach((look, i) => { if (view.looks[i] === look) view.looks[i] = source[i]; });
    view = source = own = null;
  }
  function set(d) {
    const current = ctx.app?.weatherView ?? null;
    if (!(d > 0.002) || !Array.isArray(current?.looks)) { release(); return; }
    if (current !== view) {
      release();
      view = current;
      source = view.looks.slice();
      own = source.map(look => blendLooks([look], [1]));
    }
    for (let i = 0; i < own.length; i++) {
      // Somebody handed the view another look meanwhile: that one is the new original.
      if (view.looks[i] !== own[i]) { source[i] = view.looks[i]; view.looks[i] = own[i]; }
      dimLook(blendLooks([source[i]], [1], own[i]), d);
    }
  }
  return { set, release };
}

export function create(ctx) {
  const dimmer = createDimmer(ctx);
  const seen = new Set();
  const active = [];
  let age = 0, lastPhase = null;

  function start(unit) {
    const def = unit.def, { x, y, z } = unit;
    active.push({ spec: ENTRANCES[def.id], t: 0, x, y, z, radius: def.radius ?? 2, height: def.height ?? 4, carry: 0, thump: 0 });
    ctx.announce?.({ key: `boss:${def.id}`, tone: 'danger', stripes: true, title: def.name,
      detail: bossModel({ boss: { name: def.name, hp: 1, maxHp: 1 } }).title, ms: 3400, priority: 5, target: { x, z } });
  }

  /** One frame of a running entrance; false once it is over. */
  function run(e, dt, camera) {
    const spec = e.spec, fx = ctx.fx;
    e.t += dt;
    if (e.t >= spec.seconds) return false;
    for (; e.thump < spec.thumps.length && e.t >= spec.thumps[e.thump]; e.thump++) {
      const eye = camera?.position;
      const dist = eye ? Math.hypot(e.x - eye.x, e.z - eye.z) : Infinity;
      // Felt everywhere on the line, hardest up close.
      fx?.shake?.(spec.shake * (e.thump ? 0.75 : 1) * (0.35 + 0.65 * (1 - smooth(30, spec.reach, dist))));
      fx?.emit?.('dust', [e.x, e.y + 0.4, e.z], { count: 14, scale: e.radius, jitter: e.radius * 1.4, spread: 1.35, speed: 2.2, ground: e.y });
      fx?.sparks?.(e.x, e.y + 0.6, e.z, 16, { color: 0xff8a2a, speed: 9, size: 1.3, life: 0.7 });
    }
    e.carry += spec.embers * (1 - smooth(spec.seconds * 0.55, spec.seconds, e.t)) * dt;
    const count = Math.floor(e.carry);
    if (count > 0) {
      e.carry -= count;
      fx?.emit?.('ember', [e.x, e.y + e.radius * 0.7, e.z],
        { count, dir: [0, 1, 0], spread: 0.35, speed: 1.5 + e.height * 0.12, scale: 1.8, life: 1.6, jitter: e.radius * 1.3 });
    }
    return true;
  }

  return {
    update(dt, frame) {
      const state = frame.state;
      const step = Math.min(0.1, Math.max(0, dt || 0));
      if (state) {
        age += step;
        if (seen.size < TYPES && state.phase !== 'victory' && state.phase !== 'defeat') {
          for (const unit of ctx.units.units.values()) {
            const id = unit.def.id;
            // goneAt: already out of the snapshots and only drawn until presented time catches up (a rematch's old boss).
            if (!Object.hasOwn(ENTRANCES, id) || seen.has(id) || !unit.present || unit.goneAt != null || unit.state === UNIT_STATE.DYING) continue;
            seen.add(id);
            if (age > JOIN_GRACE_S) start(unit);
          }
        }
      }
      let dark = 0;
      for (let i = active.length - 1; i >= 0; i--) {
        if (run(active[i], step, frame.camera)) dark = Math.max(dark, dimAt(active[i].spec, active[i].t));
        else active.splice(i, 1);
      }
      dimmer.set(dark);
    },
    onState(state) {
      if (!state) return;
      // A rematch gets its entrances again.
      if ((lastPhase === 'victory' || lastPhase === 'defeat') && state.phase === 'build' && state.wave === 0) {
        seen.clear();
        active.length = 0;
      }
      lastPhase = state.phase;
    },
    dispose() {
      active.length = 0;
      dimmer.release();
    },
  };
}
