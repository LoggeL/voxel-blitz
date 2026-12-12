// QV-6 QUARRY. Both rigs have the same bearings and pack rails. Only a
// server-confirmed block can occupy the cradle; charge by itself opens it.
import { createQuarryCore } from '../weapons/quarry-core.js';
import { canQuarryBlock } from '../../../shared/quarry-rules.js';

const clamp01 = value => Math.max(0, Math.min(1, Number(value) || 0));
function ramp(t, start, end) {
  const x = clamp01((t - start) / (end - start));
  return x * x * (3 - 2 * x);
}

export class QuarryMotion {
  constructor(model, world = false) {
    this.parts = model.extra.userData.quarry;
    this.trigger = model.triggerGroup;
    this.world = world;
    this.reset();
  }

  reset(mag = this.parts.cells.length) {
    this.shotAge = Infinity;
    this.catchAge = 0;
    this.heavy = false;
    this.block = 0;
    this.rpm = 0;
    this.dial = 0;
    this.catchPull = 0;
    this.parts.rotor.rotation.x = 0;
    this.parts.core.visible = false;
    this.parts.leftFork.rotation.y = this.parts.rightFork.rotation.y = 0;
    this.trigger.rotation.x = 0;
    if (this.parts.needle) this.parts.needle.rotation.z = 0;
    for (const material of this.parts.emitters) material.emissiveIntensity = 1;
    this.setState(mag, 0);
  }

  setState(mag, block, heldSeconds = 0) {
    // The inserts ride the physical pack. No fabricated "full" frame while
    // waiting for an interrupted reload or a late inventory update.
    if (Number.isFinite(mag)) {
      for (let i = 0; i < this.parts.cells.length; i++) this.parts.cells[i].visible = i < mag;
    }
    const next = canQuarryBlock(block) ? block : 0;
    if (this.block !== next) {
      this.block = next;
      this.catchAge = 0;
      this.catchPull = 0;
      this.parts.core.visible = false;
      if (next && !this.chunk) {
        this.chunk = createQuarryCore({ edge: 0.082, world: this.world });
        this.parts.core.add(this.chunk);
      }
    }
    // A replay clip can start with the piece already in the field. Repeating
    // its initial snapshot must not rewind the rock or replay the catch.
    if (next && Number.isFinite(heldSeconds) && heldSeconds > this.catchAge) {
      this.catchAge = heldSeconds;
      this.dial = 1;
      this.rpm = 235;
    }
  }

  release() {
    this.heavy = !!this.block;
    this.shotAge = 0;
    this.rpm = Math.max(this.rpm, this.heavy ? 300 : 170);
    this.setState(undefined, 0);
  }

  update(dt, charge, draw = 1, reducedMotion = false, mapId = null) {
    const p = this.parts;
    const c = this.block ? 1 : clamp01(charge);
    this.shotAge += dt;
    const t = this.shotAge;
    const shot = (1 - ramp(t, 0.02, 0.20)) * (this.heavy ? 1 : 0.68);
    // Exact angular travel of an exponentially accelerating flywheel. A power
    // cut lets it coast much longer than the time it took to spin up.
    const target = 235 * c;
    const decay = this.rpm > target ? 4.7 : 12;
    const delta = (this.rpm - target) * (1 - Math.exp(-dt * decay));
    const turns = (target * dt + delta / decay) / 60;
    this.rpm -= delta;
    p.rotor.rotation.x = (p.rotor.rotation.x + turns * 2 * Math.PI * (reducedMotion ? 0.12 : 1)) % (2 * Math.PI);
    this.dial += (c - this.dial) * (1 - Math.exp(-dt * 26));
    if (Math.abs(this.dial - c) < 0.001) this.dial = c;
    if (p.needle) p.needle.rotation.z = -4.18 * this.dial;
    this.trigger.rotation.x = -0.19 * Math.max(ramp(c, 0, 0.22), 1 - ramp(t, 0.01, 0.085));

    // The material in flight converges on this socket. Let it cross the
    // forward lip before taking over from the world-space retrieval effect.
    let arrival = 0;
    if (this.block) {
      this.catchAge += dt;
      const age = this.catchAge;
      const seated = ramp(age, 0.12, 0.185);
      arrival = seated * (1 - ramp(age, 0.185, 0.35));
      p.core.visible = seated > 0;
      // The world-space retrieval effect tracks the socket. Only the
      // material travels, or the end of the tether would chase itself.
      this.chunk.scale.setScalar(Math.max(0.001, seated));
      this.chunk.position.z = reducedMotion ? 0 : -(1 - seated) * 0.083 + arrival * 0.012;
      this.chunk.position.y = reducedMotion ? 0 : 0.003 * Math.sin(age * 5.2);
      this.chunk.userData.pose(this.block, age, reducedMotion, mapId);
    }
    this.catchPull = reducedMotion ? 0 : arrival;
    const recoil = !reducedMotion && t < 0.32 ? 0.032 * Math.sin(t * 52) * Math.exp(-13 * t) : 0;
    const check = ramp(draw, 0.25, 0.65) * (1 - ramp(draw, 0.65, 1));
    const spread = 0.085 * this.dial + 0.027 * arrival + 0.04 * check;
    const angle = Math.min(0.13, Math.max(0, Math.max(spread, 0.118 * shot) + recoil));
    p.leftFork.rotation.y = angle;
    p.rightFork.rotation.y = -angle;
    for (const material of p.emitters) {
      material.emissiveIntensity = 1 + 1.65 * this.dial + 1.4 * arrival + 1.9 * shot;
    }
  }
}

/** A straight pull clears the rails before the wrist turns. The replacement
 * comes up along a separate arc and straightens before it enters the well.
 * All travel is evaluated at absolute reload time for seeking and late joins.
 */
export function poseQuarryReload(actions, model, f, out) {
  const { start, home, clickAt } = model.T.magTimeline;
  const { latch, mag } = model.extra.userData.quarry;
  const reach = actions._phase(f, 0.015, 0.11) * (1 - actions._phase(f, clickAt, 0.985));
  const open = actions._phase(f, 0.105, start) * (1 - actions._phase(f, 0.805, clickAt));
  const grip = actions._phase(f, start, 0.228) * (1 - actions._phase(f, home, 0.805));
  const clear = actions._phase(f, 0.228, 0.332) * (1 - actions._phase(f, 0.655, home));
  const away = actions._phase(f, 0.332, 0.475) * (1 - actions._phase(f, 0.50, 0.655));
  const fresh = actions._phase(f, 0.475, 0.50);
  const unlock = actions._contact(f, start, 0.047);
  const seat = actions._contact(f, home, 0.046);
  const lock = actions._contact(f, clickAt, 0.049);
  latch.rotation.x = -0.75 * open;

  // The gun-space mag origin is shared with the housing. Rotate about the
  // centre of the pack instead, and carry the palm in this moving frame.
  const hand = (model.quarryHand ??= mag.position.clone());
  const pivot = (model.quarryPivot ??= mag.position.clone()).set(0, -0.071, -0.229);
  // The full avatar places the spent unit at its support-side pouch. The
  // first-person wrist has to clear the lower edge of the camera instead.
  const world = model.lod === 'world';
  mag.rotation.set(-0.49 * away, (-0.23 + fresh * 0.45) * away, -0.20 * away);
  mag.position.copy(pivot).sub(hand.copy(pivot).applyQuaternion(mag.quaternion));
  mag.position.x -= (world ? 0.19 - fresh * 0.04 : 0.17 - fresh * 0.074) * away;
  mag.position.y -= 0.113 * clear + (world ? 0.04 : 0.46) * away;
  mag.position.z += (world ? 0.12 : 0.14) * away;
  mag.visible = f < 0.47 || f > 0.505;
  hand.set(-0.065, -0.091, -0.216).applyQuaternion(mag.quaternion).add(mag.position);

  const x = latch.position.x - 0.027;
  const y = latch.position.y - 0.021 - 0.026 * open;
  const z = latch.position.z - 0.037;
  actions._moveReloadHand(model, x + grip * (hand.x - x), y + grip * (hand.y - y),
    z + grip * (hand.z - z), reach);
  const glove = model.extra.userData.reloadHand?.hand;
  if (glove) {
    glove.rotation.y -= 0.24 * reach;
    glove.rotation.z -= 0.19 * reach + 0.18 * grip;
    glove.quaternion.premultiply(mag.quaternion);
  }

  const lift = actions._phase(f, 0, 0.16) * (1 - actions._phase(f, clickAt, 1));
  out.x = -0.070 * lift + 0.008 * seat;
  out.dip = 0.069 * lift - 0.012 * clear + 0.014 * seat;
  out.push = 0.039 * lift - 0.018 * seat + 0.006 * unlock;
  out.rock = 0.14 * lift - 0.035 * clear + 0.047 * seat;
  out.yaw = -0.26 * lift - 0.047 * away;
  out.roll = -0.53 * lift - 0.030 * unlock + 0.048 * seat + 0.030 * lock;
  const last = actions._reload.lastFrac;
  if (last < start && f >= start) actions._callbacks.onReloadClick(1);
  if (last < home && f >= home) actions._callbacks.onReloadClick(2);
  if (last < clickAt && f >= clickAt) actions._callbacks.onReloadClick(3);
}

export function quarryDrawOffset(f, swapping) {
  const lift = 1 - ramp(f, 0, 0.76);
  const level = 1 - ramp(f, 0.23, 0.93);
  const check = ramp(f, 0.38, 0.69) * (1 - ramp(f, 0.69, 1));
  return {
    x: 0.113 * lift - 0.016 * check,
    y: (swapping ? -0.68 : -0.26) * lift + 0.011 * check,
    z: 0.142 * lift,
    rx: -0.47 * lift + 0.033 * check,
    ry: -0.19 * lift,
    rz: -0.56 * level,
  };
}
