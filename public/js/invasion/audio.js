/**
 * Invasion sound on the game's shared audio engine:
 *
 *   audio/mixer.js     submix into engine.bus, voice caps, distance and panning
 *   audio/bank.js      Invasion-only sample bank
 *   audio/synth.js     recipe selection and procedural fallback
 *   audio/profiles.js  size, gait and loop of each unit type
 *   audio/units.js     footfalls, state cues, servo / rotor / tread loops
 *   audio/choir.js     the drone that swells with the enemies around the listener
 *   audio/cues.js      fx events and match state: weapons, telegraphs, deaths, walls, alerts
 *   audio/war.js       war-damage fires and collapses, fabricators going down
 *
 * Unit explosions and hits on units are voiced by the game (feedback.js); this adds the rest.
 * Nothing plays until the engine's context is running, and master volume applies through its bus.
 */
import { Mixer } from './audio/mixer.js';
import { InvasionBank } from './audio/bank.js';
import { isTouchDevice } from '../engine/graphics-quality.js';
import { UnitSounds } from './audio/units.js';
import { ChoirDrone } from './audio/choir.js';
import { Cues } from './audio/cues.js';
import { WarSounds } from './audio/war.js';
import * as synth from './audio/synth.js';
import { EXTRA_SOUNDS } from './audio/extras/index.js';

// shotFor is a factory of recipes. Expose it to ctx.sound with args [style, size].
const recipes = { ...synth, shotFor: (style, size = 1) => synth.shotFor(style)(size), ...EXTRA_SOUNDS };

export function create(ctx) {
  const mixer = new Mixer({
    // Phones keep the memory: the extras are synthesized there.
    bank: new InvasionBank({ whole: !isTouchDevice() }),
    getEngine: () => ctx.sfx?.objectiveAudio?.()?.engine ?? null,
    camera: () => ctx.camera,
  });
  const units = new UnitSounds(mixer);
  const choir = new ChoirDrone(mixer);
  const cues = new Cues(ctx, mixer);
  const war = new WarSounds(ctx, mixer);
  /** One sound of audio/synth.js or audio/extras/ at `pos` for the fx modules: ctx.sound(name, [x, y, z], { args, gain, ref, max, priority, cat, delay }). */
  ctx.sound = (name, pos, { args = [], gain = 0.6, ref = 7, max = 90, priority = 0.8, cat = 'structure', ...rest } = {}) => {
    if (!Object.hasOwn(recipes, name) || typeof recipes[name] !== 'function' || !mixer.ready()) return null;
    return mixer.play(recipes[name](...args), { cat, pos, gain, ref, max, priority, travel: true, ...rest });
  };
  return {
    update(dt) {
      const step = Math.min(0.25, Math.max(0, dt || 0));
      if (mixer.ready()) mixer.prune();
      units.update(step, ctx.units?.units);
      choir.update(step, ctx.units?.units);
      cues.update(step);
      war.update(step);
    },
    onEvent(entry) {
      cues.onFx(entry);
      war.onFx(entry);
    },
    onGameEvent(event) {
      cues.onHit(event);
    },
    onState(state) {
      cues.onState(state);
      war.onState(state);
    },
    dispose() {
      ctx.sound = null;
      cues.dispose();
      war.dispose();
      units.dispose();
      choir.dispose();
      mixer.dispose();
    },
  };
}
