// Every half gait cycle plants a boot. Avatars and the first-person body use
// the same phase convention, with the left foot at +π/2. Walking loudness
// mirrors what server bots can hear (server/bot-hearing.js).

import * as BLOCK from '../../../shared/world/blocks.js';
import { PHYSICS, SWIM_RULES } from '../../../shared/player-movement.js';

export const FOOTSTEP_SURFACES = Object.freeze(['stone', 'wood', 'metal', 'grass', 'gravel', 'sand', 'cloth']);
export const FOOTSTEP_SLOTS = Object.freeze(Object.fromEntries(FOOTSTEP_SURFACES.map((surface) =>
  [surface, Object.freeze([1, 2, 3].map((variant) => `movement.footstep.${surface}.${variant}`))])));

const MATERIALS = new Map();
for (const [surface, names] of Object.entries({
  wood: ['WOOD', 'PLANK', 'DUST_CRATE', 'DUST_WOOD', 'YELLOW_SIDING', 'TEAL_SIDING',
    'MC_LOG', 'MC_PLANKS', 'MC_BOOKSHELF', 'MC_CHEST', 'MC_CRAFTING', 'MC_TNT', 'BB_PINEAPPLE', 'BB_HULL', 'TIMBER', 'BIRCH_LOG'],
  metal: ['METAL', 'ACCENT', 'RUST', 'BUS_YELLOW', 'TRUCK_RED', 'MC_IRON', 'MC_GOLD', 'MC_DIAMOND', 'POOL_PANEL',
    'BB_CHUM', 'CORRUGATED_STEEL'],
  grass: ['GRASS', 'DIRT', 'LEAVES', 'MC_GRASS', 'MC_DIRT', 'MC_LEAVES', 'MC_CACTUS', 'MC_CLAY',
    'BB_PINE_LEAF', 'BB_KELP', 'MEADOW', 'DRY_GRASS', 'FIELD_WHEAT', 'MUD', 'SCORCHED_EARTH', 'PINE_NEEDLES', 'PINE_LEAVES',
    'BAILEY_TURF', 'BAILEY_STRAW', 'BAILEY_EARTH'],
  gravel: ['MC_GRAVEL', 'GRAVEL', 'BAILEY_GRAVEL'],
  sand: ['SAND', 'MC_SAND', 'BB_SAND'],
  cloth: ['MC_WOOL_WHITE', 'MC_WOOL_RED', 'MC_CLOUD', 'BARRICADE'],
})) for (const name of names) MATERIALS.set(BLOCK[name], surface);

/** Hard paving, tile, glass and unknown solid materials share the stone bank. */
export function footstepMaterial(block) {
  return MATERIALS.get(block) || 'stone';
}

/** Probe under the posed boot at physics floor height. When the boot hangs
 * off a ledge (or no pose is available), use the supporting body footprint. */
export function footstepSurfaceAt(getBlock, position, boot = null) {
  if (typeof getBlock !== 'function' || !position
    || ![position.x, position.y, position.z].every(Number.isFinite)) return 'stone';
  const { x, y, z } = position;
  const half = PHYSICS.halfW - 1e-4;
  const floor = y - 0.06;
  const cellY = Math.floor(floor);
  const ground = getBlock.groundField?.();
  function under(px, pz) {
    const cx = Math.floor(px), cz = Math.floor(pz);
    let block = getBlock(cx, cellY, cz);
    const shape = getBlock.shapeAt?.(cx, cellY, cz);
    if (shape) {
      // Carved stairs and rubble can contain several materials or air pockets.
      const { res, cells } = shape;
      const index = (v) => Math.floor((v - Math.floor(v)) * res);
      block = cells[index(px) + res * (index(floor) + res * index(pz))];
    } else if (block === BLOCK.AIR && cellY > 0 && ground && ground.topY(cx, cz) === cellY - 1
      && Math.abs(ground.surfaceY(px, pz) - y) < 0.45) {
      // A smooth slope lifts the player up to a metre above its terrain voxel.
      block = getBlock(cx, cellY - 1, cz);
    }
    return Number.isInteger(block) && block > 0 && BLOCK.isSolidBlock(block) ? block : null;
  }
  if (Number.isFinite(boot?.x) && Number.isFinite(boot.z)) {
    const block = under(boot.x, boot.z);
    if (block) return footstepMaterial(block);
  }
  for (const [dx, dz] of [[0, 0], [-half, -half], [-half, half], [half, -half], [half, half]]) {
    const block = under(x + dx, z + dz);
    if (block) return footstepMaterial(block);
  }
  return 'stone';
}

/** Independent variation per body: other players cannot change your next foot
 * or cause the same recording to repeat. Weak keys disappear with the body. */
export class FootstepVariations {
  constructor() {
    this.bodies = new WeakMap();
    this.local = { side: 1, last: {} };
  }

  next(surface = 'stone', body = null, random = Math.random, available = null) {
    if (!Object.hasOwn(FOOTSTEP_SLOTS, surface)) surface = 'stone';
    let state = this.local;
    if (body && typeof body === 'object') {
      state = this.bodies.get(body);
      if (!state) this.bodies.set(body, state = { side: 1, last: {} });
    }
    const slots = available ? FOOTSTEP_SLOTS[surface].filter(available) : FOOTSTEP_SLOTS[surface];
    const bag = state.last[surface] ??= { played: new Set(), previous: null };
    // Shuffle all loaded takes per body, including while the bank is streaming in.
    // Keep the last take out of the first draw after each refill.
    if (slots.every((slot) => bag.played.has(slot))) bag.played.clear();
    const choices = slots.filter((slot) => !bag.played.has(slot) && slot !== bag.previous);
    const slot = choices[Math.min(choices.length - 1, Math.floor(random() * choices.length))] ?? slots[0];
    if (slot) {
      bag.played.add(slot);
      bag.previous = slot;
    }
    state.side = -state.side;
    return { slot, surface, rate: 0.975 + random() * 0.05,
      gain: 0.55 * (0.96 + random() * 0.08), pan: state.side * 0.1 };
  }
}

export const STEP_SPEED_MIN = 3.2;
export const SPRINT_SPEED = 6.2;
const WALK_VOLUME = 0.45;

/** Gait phase advance in rad/s for a body moving at `speed`, `air01` airborne. */
export function gaitPhaseRate(speed, air01 = 0) {
  return (5.2 + speed * 1.25) * (1 - air01 * 0.85);
}

/** Loudness in [0, 1] of a footfall under these motion conditions, 0 for none. */
export function footstepVolume({ speed = 0, grounded = true, crouch = false, prone = false, swimming = false } = {}) {
  if (!grounded || crouch || prone || swimming || !(speed >= STEP_SPEED_MIN)) return 0;
  const t = Math.max(0, Math.min(1, (speed - STEP_SPEED_MIN) / (SPRINT_SPEED - STEP_SPEED_MIN)));
  return WALK_VOLUME + (1 - WALK_VOLUME) * t;
}

/** Index of the stride a gait phase is in; changes once per footfall. */
export function strideIndex(phase) {
  return Math.floor((phase - Math.PI / 2) / Math.PI);
}

/** Whether a foot landed while the phase moved from `before` to `after`. */
export function strideCrossed(before, after) {
  return strideIndex(before) !== strideIndex(after);
}

// Ignore the small airborne corrections at seams. An ordinary jump (8.2 m/s
// at takeoff) lands partway up the scale, leaving room for a drop off a ledge.
const LANDING_MIN_SPEED = 1.5;
const LANDING_FULL_SPEED = 13;

export function landingIntensity(speed) {
  if (!Number.isFinite(speed)) return 0;
  return Math.max(0, Math.min(1, (speed - LANDING_MIN_SPEED) / (LANDING_FULL_SPEED - LANDING_MIN_SPEED)));
}

// Movement treats water and lava as swimmable. A flood can also wet air cells.
export function inLava(getBlock, pos) {
  return !!pos && getBlock?.(Math.floor(pos.x), Math.floor(pos.y + .55), Math.floor(pos.z)) === BLOCK.MC_LAVA;
}

/** Water entry follows the last dry descent. In shallow water the boots still
 * plant, while a floating swimmer's kick uses the body's own swim cycle. */
export class WaterCadence {
  constructor() { this.reset(); }

  reset() {
    this.wet = null;
    this.fall = 0;
    this.phase = null;
    this.hold = 0;
  }

  update(dt, motion, planted) {
    if (!(dt > 0) || dt > .25 || motion.active === false || motion.vaulting) {
      this.reset();
      return null;
    }
    this.hold = Math.max(0, this.hold - dt);
    const entered = this.wet === false;
    this.wet = !!motion.swimming;
    if (!this.wet) {
      this.fall = Math.max(0, -motion.verticalVelocity || 0);
      this.phase = null;
      return null;
    }
    const floating = motion.grounded === false;
    const speed = Number.isFinite(motion.speed) ? motion.speed : 0;
    const effort = Math.max(0, Math.min(1, speed / SWIM_RULES.speed));
    const before = this.phase;
    this.phase = !floating ? null : Number.isFinite(motion.swimPhase)
      ? motion.swimPhase : (before ?? 0) + dt * (2.4 + 3.4 * effort);
    if (this.hold > 0) return null;
    if (entered && this.fall > 2.4) {
      this.hold = .38;
      return { event: 'splash', strength: Math.min(1, .22 + this.fall / 15) };
    }
    if (speed < .65 || motion.crouch || motion.prone) return null;
    if (floating ? before == null || !strideCrossed(before, this.phase) : !planted) return null;
    this.hold = .22;
    return { event: floating ? 'swim' : 'wade', strength: .28 + .72 * effort };
  }
}

// Bake the little trapped-air pops into short mono sources per kind of
// contact. A busy shoreline still costs one world voice per moving swimmer.
const waterBuffers = new WeakMap();
export function renderWaterContact(out, primitives, ctx, addCleanup, event) {
  const splash = event === 'splash';
  const swim = event === 'swim';
  const duration = splash ? .66 : swim ? .45 : .31;
  const rate = ctx.sampleRate;
  const t0 = primitives.nowT();
  let bank = waterBuffers.get(ctx);
  if (!bank) waterBuffers.set(ctx, bank = new Map());
  let takes = bank.get(event);
  if (!takes) bank.set(event, takes = { last: -1, buffers: [] });
  const index = (takes.last + 1 + Math.floor(Math.random() * 3)) % 4;
  takes.last = index;
  if (!takes.buffers[index]) {
    const buffer = ctx.createBuffer(1, Math.ceil(rate * duration), rate);
    const data = buffer.getChannelData(0);
    const count = splash ? 635 : swim ? 320 : 205;
    // The displaced water closes over the arm or boot in a second cluster
    // after the initial contact. Larger bubbles ring lower and last longer.
    const returning = primitives.rnd(.35, .59);
    const base = primitives.rnd(540, 780) * (swim ? .82 : 1);
    for (let i = 0; i < count; i++) {
      const progress = Math.random() < .26
        ? returning + primitives.rnd(-.12, .12) : Math.random() ** 1.2;
      const start = Math.floor(progress * data.length * .9);
      const hz = base + Math.random() ** 1.35 * (swim ? 3100 : 4800);
      const length = Math.min(data.length - start, Math.round(rate * primitives.rnd(8, 24) / hz));
      const level = primitives.rnd(.019, .123) * (1 - progress ** 2);
      for (let j = 0; j < length; j++) {
        const x = j / length;
        const phase = 2 * Math.PI * hz * j / rate * (1 + x * .11);
        data[start + j] += Math.sin(phase) * level * (1 - x) ** 3;
      }
    }
    takes.buffers[index] = buffer;
  }
  const drops = ctx.createBufferSource();
  drops.buffer = takes.buffers[index];
  drops.playbackRate.value = primitives.rnd(.88, 1.12);
  drops.connect(out);
  drops.start(t0 + (swim ? .025 : .003));
  addCleanup(out, () => { drops.stop(); drops.disconnect(); });
  // The initial push and the trailing sheet of spray have different envelopes.
  const pitch = primitives.rnd(.82, 1.14);
  primitives.hiss(out, { t0, filter: 'lowpass', f: (splash ? 850 : 520) * pitch, q: .79, sweepTo: 230,
    sweepMs: duration * .45, att: swim ? primitives.rnd(.04, .11) : primitives.rnd(.014, .03),
    dec: duration * .83, g: splash ? .84 : .64, rate: primitives.rnd(.72, 1.14) });
  primitives.hiss(out, { t0: t0 + .013, filter: 'bandpass', f: (swim ? 1270 : 3120) * pitch, q: 1.2,
    sweepTo: 980, sweepMs: duration * .62, rate: primitives.rnd(.78, 1.15),
    att: duration * primitives.rnd(.11, .26), dec: duration * .78, g: swim ? .129 : .19 });
  primitives.hiss(out, { t0: t0 + duration * primitives.rnd(.14, .26), filter: 'bandpass',
    f: (swim ? 525 : 1320) * pitch, q: .75, sweepTo: 980, sweepMs: duration * .6,
    rate: primitives.rnd(.8, 1.08), att: duration * .25, dec: duration * .58, g: swim ? .19 : .147 });
}

/** Local ground contact, read by the legs, weapon and sound on the same frame. */
export class FootstepCadence {
  constructor() {
    this.waterCadence = new WaterCadence();
    this.reset();
  }

  reset() {
    this.water = null;
    this.waterCadence.reset();
    this._resetGait();
  }

  _resetGait() {
    this.phase = 0;
    this.side = -1;
    this.stepVolume = 0;
    this.landing = 0;
    this.wasGrounded = null;
    this.descentSpeed = 0;
  }

  /** Returns walking volume for audio-only callers (e.g. pilot wallrunning). */
  update(dt, motion = {}) {
    this.planted = false;
    const volume = this._walk(dt, motion);
    this.water = this.waterCadence.update(dt, motion, this.planted);
    return volume;
  }

  _walk(dt, motion) {
    // On a shallow bottom the feet still walk, without a dry boot sound.
    if (motion.active === false || motion.vaulting || (motion.swimming && motion.grounded === false)) {
      this._resetGait();
      return 0;
    }
    this.stepVolume = this.landing = 0;
    if (!(dt > 0)) return 0;
    if (motion.grounded === false) {
      this.wasGrounded = false;
      // Standalone previews sample the last airborne speed. A cushion or
      // upward impulse can arrest a fall before the boots touch down.
      this.descentSpeed = Number.isFinite(motion.verticalVelocity) ? Math.max(0, -motion.verticalVelocity) : 0;
      return 0;
    }
    if (this.wasGrounded === false && !motion.swimming && !motion.prone) {
      const speed = motion.landingSpeed ?? this.descentSpeed;
      this.landing = landingIntensity(speed);
    }
    this.wasGrounded = true;
    if (this.landing > 0) {
      // Resume walking from the planted boot, with a full step before the
      // other foot strikes. Landings get just one, centered, sound.
      const plant = Math.round((this.phase - Math.PI / 2) / Math.PI);
      this.phase = Math.PI / 2 + plant * Math.PI;
      this.side = plant % 2 === 0 ? -1 : 1;
      return 0;
    }
    const speed = Number.isFinite(motion.speed) ? motion.speed : 0;
    if (speed < 0.2) return 0;
    // Wrap by a whole number of strides so precision holds over long sessions.
    if (this.phase > 1000 * Math.PI) this.phase -= 1000 * Math.PI;
    const before = this.phase;
    this.phase += dt * gaitPhaseRate(speed);
    if (strideCrossed(before, this.phase)) {
      this.planted = true;
      this.side = strideIndex(this.phase) % 2 === 0 ? -1 : 1;
      this.stepVolume = footstepVolume(motion);
    }
    return this.stepVolume;
  }
}
