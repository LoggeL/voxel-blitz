/**
 * A relic in the player's own hands: model, both gloves, arms, and how it moves. Poses are keyed as a place of the
 * fists, a direction of the relic's +Y (or +Z) axis and a roll; a move always starts from wherever the last one was
 * stopped, so blows run into each other. A blow that meets something stands still for a moment (`stop`), kicks the
 * camera and goes on.
 *
 *   show(id) / hide('drop' | 'spent')      play(name, { side })      stop(seconds, kick)
 *   update(dt, frame)   frame: { speed, pitch, yaw, aspect, grounded, reduced, held, ... } -> camera is kicked after it
 */
import * as THREE from '../../../vendor/three.module.js';
import { createBlenderParts } from '../../../engine/blender-assets.js';
import { SkinLayer } from '../../../cosmetics/skin-layer.js';
import { normalizeCosmeticLoadout } from '../../../../../shared/career.js';
import { palette as salvager } from '../../../cosmetics/skins/salvager.js';
import { palette as revenant } from '../../../cosmetics/skins/revenant.js';
import { ViewmodelArms } from '../../../guns/viewmodel-arms.js';
import { RELICS, notesFor } from '../../../../../shared/invasion/extras/relics.js';
import { buildRelic, hangChain } from './forge.js';

const GLOVE = Object.freeze({ 'glove leather': 0x22252a, 'ceramic armor': 0x15171a, webbing: 0xb09a72 });
const CHARACTER = Object.freeze({ salvager, revenant });
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const smooth = t => { const c = clamp(t, 0, 1); return c * c * (3 - 2 * c); };
/** Eases by name: `in` gathers speed (a blow), `out` runs out of it. */
const EASE = { in: t => t * t, out: t => 1 - (1 - t) * (1 - t), whip: t => t ** 2.6, soft: smooth, back: t => 1 + 2.2 * (t - 1) ** 3 + 1.2 * (t - 1) ** 2 };

const _x = new THREE.Vector3(), _y = new THREE.Vector3(), _z = new THREE.Vector3(), _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler();
/** Orientation with +Y along `dir` and +Z as near to `front` as that allows. */
function along(dir, front) {
  _y.fromArray(dir).normalize();
  _z.fromArray(front);
  _z.addScaledVector(_y, -_z.dot(_y)).normalize();
  _x.crossVectors(_y, _z);
  return new THREE.Quaternion().setFromRotationMatrix(_m.makeBasis(_x, _y, _z));
}
const turned = (x, y, z) => new THREE.Quaternion().setFromEuler(new THREE.Euler(x, y, z, 'YXZ'));
const key = (at, q) => ({ p: new THREE.Vector3().fromArray(at), q });
const haft = (at, dir, front = [-0.15, 0.3, 1]) => key(at, along(dir, front));
const held = (at, x, y, z) => key(at, turned(x, y, z));

/**
 * moves: name -> [[seconds, key, ease], ...]; the last key is held until the move is over, then `idle` takes it back.
 * grips: where each fist holds on: [x, y, z], fingers, back of the hand. A missing one leaves that hand off.
 */
const RIGS = {
  clapper: {
    idle: haft([0.17, -0.3, -0.52], [0.34, 0.62, -0.7]),
    sprint: haft([0.12, -0.33, -0.44], [0.72, 0.62, -0.12]),
    from: haft([0.32, -0.85, -0.4], [0.7, 0.3, -0.6]),
    grips: { r: [[0, 0.03, 0], [0, 0, -1], [1, 0.1, 0.25]], l: [[0, -0.17, 0], [0, 0.1, -1], [-1, 0, 0.2]] },
    moves: {
      // From the right shoulder across the view, and back the other way.
      sweepR: [[0.075, haft([0.34, -0.2, -0.4], [0.72, 0.66, -0.2], [-0.3, 0.2, 1]), 'out'], [0.135, haft([0.14, -0.27, -0.42], [0.04, 0.12, -0.99], [0.2, 0.9, 0.4]), 'in'],
        [0.22, haft([-0.14, -0.25, -0.5], [-0.76, -0.02, -0.65], [0.5, 0.8, 0.2]), 'out'], [0.36, haft([-0.2, -0.28, -0.46], [-0.74, 0.36, -0.57], [0.3, 0.8, 0.6]), 'out'], [0.5, haft([-0.14, -0.31, -0.48], [-0.42, 0.6, -0.68]), 'soft']],
      sweepL: [[0.075, haft([-0.26, -0.22, -0.42], [-0.74, 0.6, -0.28], [0.3, 0.6, 0.8]), 'out'], [0.135, haft([0.04, -0.28, -0.42], [-0.02, 0.12, -0.99], [-0.2, 0.9, 0.4]), 'in'],
        [0.22, haft([0.24, -0.24, -0.5], [0.76, 0, -0.65], [-0.4, 0.8, 0.3]), 'out'], [0.36, haft([0.3, -0.27, -0.46], [0.72, 0.4, -0.57], [-0.3, 0.6, 0.8]), 'out'], [0.5, haft([0.24, -0.3, -0.5], [0.5, 0.58, -0.64]), 'soft']],
      toll: [[0.2, haft([0.14, -0.08, -0.46], [0.3, 0.92, -0.1]), 'out'], [0.32, haft([0.1, 0.02, -0.4], [0.16, 0.86, 0.46]), 'out'],
        [0.42, haft([0.1, -0.35, -0.42], [-0.08, 0, -1], [0, 1, 0]), 'whip'], [0.76, haft([0.11, -0.37, -0.42], [-0.08, -0.03, -1], [0, 1, 0]), 'soft'], [1, haft([0.14, -0.32, -0.5], [0.2, 0.3, -0.92], [0, 0.9, 0.4]), 'soft']],
    },
  },
  organ: {
    idle: held([0.36, -0.36, -0.56], 0.12, 0.12, -0.14),
    sprint: held([0.36, -0.42, -0.5], -0.12, 0.55, -0.3),
    from: held([0.4, -0.75, -0.1], -0.8, 0.2, -0.7),
    grips: { r: [[0, -0.055, 0.015], [0, 0.1, -1], [1, 0.25, 0.1]], l: [[-0.095, -0.045, -0.27], [0.25, 0.15, -1], [-0.45, 0.8, 0.4]] },
    moves: {
      play: [[0.05, held([0.38, -0.29, -0.36], 0.34, 0.1, -0.08), 'out'], [0.2, held([0.37, -0.34, -0.46], 0.2, 0.11, -0.12), 'soft'], [0.48, held([0.36, -0.36, -0.56], 0.12, 0.12, -0.14), 'soft']],
    },
  },
  saw: {
    idle: held([0.36, -0.31, -0.74], 0.5, -0.5, 0.1),
    sprint: held([0.42, -0.32, -0.6], 0.2, -1.05, 0.2),
    from: held([0.5, -0.9, -0.4], 1.0, -0.4, 0.3),
    grips: { r: [[0.056, 0, 0.082], [0.05, -0.1, -1], [0.25, 1, 0]], l: [[-0.058, 0, 0.082], [-0.05, -0.1, -1], [-0.25, 1, 0]] },
    reach: [[0, 0.02, 0.05], [-0.18, 1, -0.3], [0.35, 0.25, 1]], open: held([0.2, -0.17, -0.54], 0, 0, 0),
    moves: {
      throw: [[0.045, held([0.44, -0.2, -0.36], 0.35, -0.95, 0.35), 'out'], [0.1, held([0.08, -0.16, -0.86], 1.15, -0.1, -0.2), 'in']],
      catch: [[0.02, held([0.2, -0.14, -0.7], 0.62, -0.25, 0.0), 'soft'], [0.1, held([0.36, -0.25, -0.36], 0.34, -0.72, 0.22), 'out'], [0.3, held([0.36, -0.31, -0.74], 0.5, -0.5, 0.1), 'back']],
      fumble: [[0.03, held([0.2, -0.2, -0.6], 0.6, -0.2, 0.0), 'soft'], [0.14, held([0.42, -0.44, -0.3], 0.1, -0.9, 0.7), 'out'], [0.3, held([0.38, -0.4, -0.45], 0.35, -0.7, -0.15), 'soft'], [0.5, held([0.36, -0.31, -0.74], 0.5, -0.5, 0.1), 'soft']],
      grind: [[0.12, held([0.13, -0.22, -0.78], 0.08, -1.24, 0.02), 'out']],
    },
  },
  censer: {
    idle: held([0.25, 0.03, -0.62], 0, 0.25, 0),
    sprint: held([0.26, -0.04, -0.54], 0, 0.5, 0.1),
    from: held([0.3, -0.7, -0.4], 0, 0.3, 0.3),
    grips: { r: [[0, 0, 0], [0.1, 0.15, -1], [0.25, 1, 0.2]] },
    moves: {
      throw: [[0.09, held([0.32, 0.06, -0.3], 0.5, 0.3, -0.3), 'out'], [0.18, held([0.1, 0.0, -0.72], -0.7, 0.05, 0.1), 'in'], [0.4, held([0.13, -0.09, -0.62], -0.35, 0.1, 0), 'out']],
      pull: [[0.3, held([0.16, -0.13, -0.56], -0.3, 0.15, 0), 'soft']],
      wrench: [[0.05, held([0.22, -0.28, -0.36], 0.4, 0.3, -0.2), 'out'], [0.4, held([0.25, 0.03, -0.62], 0, 0.25, 0), 'soft']],
    },
  },
};

/** The pot hangs this far under the fist, the rest of its chain is wound round it. */
const SHORT = 0.27, POT = 0.74;

/** Spring toward 0 that is kicked: x, v. */
class Spring {
  constructor(k, d) { this.k = k; this.d = d; this.x = 0; this.v = 0; }
  step(dt) { this.v += (-this.k * this.x - this.d * this.v) * dt; this.x += this.v * dt; return this.x; }
}

export class RelicHands {
  constructor(parent, forge) {
    this.forge = forge;
    this.root = new THREE.Group();
    this.root.name = 'relic-hands';
    this.root.visible = false;
    parent.add(this.root);
    this.stage = new THREE.Group();
    this.root.add(this.stage);
    this.relics = new Map();
    this.relic = null;
    this.rig = null;
    this.level = 0;
    this.pose = { p: new THREE.Vector3(), q: new THREE.Quaternion() };
    this.start = { p: new THREE.Vector3(), q: new THREE.Quaternion() };
    this.move = null;
    this.frozen = 0;
    this.clock = 0;
    this.kick = { pitch: new Spring(210, 17), roll: new Spring(170, 15), push: new Spring(190, 17) };
    this.lag = { x: 0, y: 0, yaw: null, pitch: 0 };
    this.swing = { x: 0, z: 0, vx: 0, vz: 0 };
    this.spin = 0;
    this.away = false;
    this.arms = new ViewmodelArms(parent);
    this.arms.root.name = 'relic-arms';
    this.model = { root: this.root };
    this._buildGloves();
  }

  _buildGloves() {
    const leather = new THREE.MeshStandardMaterial({ color: 0x202831, roughness: 0.88 }), plate = new THREE.MeshStandardMaterial({ color: 0x667582, roughness: 0.72 });
    const box = this.box = new THREE.BoxGeometry(1, 1, 1);
    this.plain = [leather, plate];
    this.hands = {};
    for (const side of ['l', 'r']) {
      const hand = new THREE.Group();
      hand.name = `hand_${side}`;
      hand.userData.plain = [[leather, [0.09, 0.05, 0.11], [0, 0, 0]], [plate, [0.08, 0.014, 0.06], [0, 0.03, 0.01]], [leather, [0.085, 0.035, 0.05], [0, -0.012, -0.07]]].map(([material, size, at]) => {
        const mesh = new THREE.Mesh(box, material);
        mesh.scale.set(...size); mesh.position.set(...at);
        hand.add(mesh);
        return mesh;
      });
      this.stage.add(hand);
      this.hands[side] = hand;
    }
  }

  /** The gun's own gloves, once their asset is there; the right one also open, to catch with. */
  _gloves() {
    if (this.gloved) return;
    let ready = true;
    for (const [side, hand] of Object.entries(this.hands)) for (const pose of side === 'r' ? ['grip', 'support'] : ['grip']) {
      const poses = hand.userData.poses ??= {};
      if (poses[pose]) continue;
      const node = createBlenderParts('hands', { names: [pose] })?.[pose];
      if (!node) { ready = false; continue; }
      for (const mesh of node.children) for (const material of [].concat(mesh.material)) {
        const color = GLOVE[material.userData.partMaterial];
        if (color !== undefined) material.userData.paletteColor = color;
      }
      const inner = poses[pose] = new THREE.Group();
      inner.userData.blenderAsset = 'hands';
      inner.visible = pose === 'grip';
      if (side === 'l') inner.scale.x = -1;
      inner.add(...node.children);
      hand.add(inner);
      for (const mesh of hand.userData.plain) mesh.visible = false;
    }
    this.gloved = ready;
    if (ready) this._tint();
  }

  setCosmetics(loadout) {
    this.arms.setCosmetics(loadout);
    const id = normalizeCosmeticLoadout(loadout).characterSkin;
    if (id === this.skin) return;
    this.skin = id;
    this._tint();
  }

  _tint() {
    this.layer?.clear();
    this.layer = null;
    const palette = CHARACTER[this.skin];
    if (!palette || !this.gloved) return;
    this.layer = new SkinLayer();
    for (const hand of Object.values(this.hands)) this.layer.tint(hand, { [0x22252a]: palette.glove, [0x15171a]: palette.armor, [0xb09a72]: palette.cuff }, { includeHands: true });
  }

  show(id) {
    if (this.relic) this.relic.root.visible = false;
    if (!this.relics.has(id)) {
      const relic = buildRelic(id, this.forge);
      this.relics.set(id, relic);
      this.stage.add(relic.root);
    }
    this.relic = this.relics.get(id);
    this.relic.root.visible = true;
    this.rig = RIGS[id];
    this.id = id;
    this.opened = null;
    this.level = 0;
    this.leaving = false;
    this.away = false;
    this.move = null;
    this.pose.p.copy(this.rig.from.p); this.pose.q.copy(this.rig.from.q);
    this.swing.x = 0.5; this.swing.z = 0.3;
    for (const [side, hand] of Object.entries(this.hands)) {
      const grip = this.rig.grips[side];
      hand.visible = !!grip;
      if (grip) this._seat(hand, ...grip);
    }
  }

  /** Close a glove around a point: `fingers` where the knuckles look, `back` the back of the hand. */
  _seat(hand, at, fingers, back) {
    _z.fromArray(fingers).normalize().negate();
    _y.fromArray(back);
    _y.addScaledVector(_z, -_y.dot(_z)).normalize();
    _x.crossVectors(_y, _z);
    hand.quaternion.setFromRotationMatrix(_m.makeBasis(_x, _y, _z));
    // Its grip channel lies under the palm, not in the origin.
    hand.position.set(0, 0.014, 0.03).applyQuaternion(hand.quaternion).add(_x.fromArray(at));
  }

  hide() { if (this.relic) this.leaving = true; }
  get shown() { return this.root.visible; }

  play(name, rate = 1) {
    const keys = this.rig?.moves[name];
    if (!keys) return;
    this.start.p.copy(this.pose.p); this.start.q.copy(this.pose.q);
    this.move = { name, keys, t: 0, rate };
    this.frozen = 0;
  }
  get playing() { return this.move?.name ?? null; }

  /** The blow has met something: hold it there, `weight` 0..1. */
  stop(weight) {
    this.frozen = Math.max(this.frozen, 0.03 + weight * 0.075);
    this.kick.push.v += 1.1 * weight;
  }
  /** Knock the view: radians per second. */
  jolt(pitch, roll) { this.kick.pitch.v += pitch; this.kick.roll.v += roll; }

  _sample(dt, frame) {
    const m = this.move, rig = this.rig;
    if (m) {
      if (this.frozen > 0) this.frozen -= dt;
      else m.t += dt * m.rate;
      let from = this.start, t0 = 0;
      for (const [t1, to, ease] of m.keys) {
        if (m.t < t1) {
          const k = EASE[ease]((m.t - t0) / (t1 - t0));
          this.pose.p.lerpVectors(from.p, to.p, k);
          this.pose.q.slerpQuaternions(from.q, to.q, clamp(k, 0, 1));
          return;
        }
        from = to; t0 = t1;
      }
      this.pose.p.copy(from.p); this.pose.q.copy(from.q);
      if (!frame.held) this.move = null;
      return;
    }
    const rest = this.away && rig.open ? rig.open : frame.sprint && !frame.busy ? rig.sprint : rig.idle, k = 1 - Math.exp(-dt * 9);
    this.pose.p.lerp(rest.p, k);
    this.pose.q.slerp(rest.q, k);
  }

  update(dt, frame) {
    this.clock += dt;
    if (!this.relic) return;
    this.level += ((this.leaving ? 0 : 1) - this.level) * (1 - Math.exp(-dt * (this.leaving ? 16 : 8)));
    if (this.leaving && this.level < 0.04) {
      this.relic.root.visible = false;
      this.relic = null;
      this.root.visible = false;
      this.arms.update(this.model, frame.pitch, false, dt);
      return;
    }
    this.root.visible = frame.visible;
    this._gloves();
    this._sample(dt, frame);

    // The relic is heavy: it comes after the view and swings with the step.
    const lag = this.lag, turn = lag.yaw === null ? 0 : Math.atan2(Math.sin(frame.yaw - lag.yaw), Math.cos(frame.yaw - lag.yaw)), nod = frame.pitch - lag.pitch;
    lag.yaw = frame.yaw; lag.pitch = frame.pitch;
    const ease = 1 - Math.exp(-dt * 8);
    lag.x += (clamp(turn / Math.max(dt, 0.004) * 0.022, -0.1, 0.1) - lag.x) * ease;
    lag.y += (clamp(-nod / Math.max(dt, 0.004) * 0.018, -0.07, 0.07) - lag.y) * ease;
    const calm = frame.reduced ? 0.25 : 1, walk = clamp(frame.speed / 5, 0, 1.3) * (frame.grounded ? 1 : 0.2);
    this.step = (this.step ?? 0) + dt * (3.2 + frame.speed * 1.15);
    const bobX = Math.sin(this.step) * 0.013 * walk * calm, bobY = -Math.abs(Math.cos(this.step)) * 0.018 * walk * calm, breath = Math.sin(this.clock * 1.7) * 0.004;
    const push = this.kick.push.step(dt), low = (1 - this.level) * 0.7;
    // Portrait screens show a narrow slice: everything comes in toward the middle and a little away.
    const narrow = smooth((1.25 - frame.aspect) / 0.75), P = this.pose.p, stage = this.stage;
    stage.position.set(P.x * (1 - 0.62 * narrow) + lag.x + bobX, P.y - low + bobY + breath + lag.y - 0.02 * narrow, P.z + push * 0.1 - 0.16 * narrow);
    stage.quaternion.copy(this.pose.q);
    stage.quaternion.premultiply(_q.setFromEuler(_e.set(lag.y * 1.4 + push * 0.12, lag.x * 1.2, bobX * 1.6 - lag.x * 0.8, 'YXZ')));
    stage.scale.setScalar(1 - 0.22 * narrow);
    this[`_${this.id}`](dt, frame);
    this._open(this.away);
    this.arms.update(this.model, frame.pitch, this.root.visible, dt);
  }

  /** The thrown saw leaves an open right hand that waits for it. */
  _open(open) {
    if (this.opened === open) return;
    this.opened = open;
    const { r, l } = this.hands, poses = r.userData.poses ?? {};
    if (open) this._seat(r, ...this.rig.reach); else for (const [side, hand] of [['r', r], ['l', l]]) if (this.rig.grips[side]) this._seat(hand, ...this.rig.grips[side]);
    l.visible = !!this.rig.grips.l && !open;
    if (poses.support && poses.grip) { poses.support.visible = open; poses.grip.visible = !open; }
  }

  /** The kick on the view, after everything else has set it. */
  shakeCamera(camera, dt, reduced) {
    const s = reduced ? 0.2 : 1, pitch = this.kick.pitch.step(dt), roll = this.kick.roll.step(dt);
    if (Math.abs(pitch) + Math.abs(roll) < 1e-4) return;
    camera.rotation.x += pitch * s;
    camera.rotation.z += roll * s;
  }

  /** What hangs swings: a damped pendulum driven by how the fist moves. Angles in the camera's frame. */
  _pendulum(dt, stiffness, damping, drive) {
    const s = this.swing, h = Math.min(dt, 0.03), P = this.stage.position, was = this.wasAt ??= P.clone();
    const ax = (P.x - was.x) / Math.max(dt, 0.004), az = (P.z - was.z) / Math.max(dt, 0.004);
    was.copy(P);
    s.vx += (-stiffness * s.x - damping * s.vx - clamp(ax, -4, 4) * drive - this.lag.x * drive * 5) * h; s.vz += (-stiffness * s.z - damping * s.vz + clamp(az, -4, 4) * drive) * h;
    s.x = clamp(s.x + s.vx * h, -1.5, 1.5); s.z = clamp(s.z + s.vz * h, -1.5, 1.5);
  }

  _clapper(dt) {
    this._pendulum(dt, 60, 4, 34);
    const { tail, tailAt } = this.relic, s = this.swing;
    // The torn chain hangs straight down whatever the haft does: gravity in the relic's frame.
    _y.set(Math.sin(s.x) * 0.9, -1, Math.sin(s.z) * 0.9).normalize().applyQuaternion(_q.copy(this.stage.quaternion).invert());
    let x = 0, y = tailAt, z = 0;
    for (let i = 0; i < tail.count; i++) {
      const lead = 1 - i / tail.count * 0.25, dx = _y.x + (0 - _y.x) * (1 - lead), dy = _y.y - (1 - lead) * 0.2, dz = _y.z;
      tail.userData.link(i, x + dx * 0.022, y + dy * 0.022, z + dz * 0.022, dx, dy, dz);
      x += dx * 0.043; y += dy * 0.043; z += dz * 0.043;
    }
    tail.userData.commit();
    const heat = this.heat = Math.max(0.75 + 0.2 * Math.sin(this.clock * 2.4), (this.heat ?? 0) - dt * 2.2);
    this.relic.set(heat);
  }

  _organ(dt, frame) {
    const relic = this.relic, notes = frame.held ? notesFor(frame.heldMs) : 0, shake = notes / 6;
    for (let i = 0; i < 6; i++) {
      const on = i < notes, target = on ? 1.7 + 0.5 * Math.sin(this.clock * 34 + i) : 0.12;
      this.glow ??= new Float32Array(6);
      this.glow[i] += (target - this.glow[i]) * (1 - Math.exp(-dt * (on ? 40 : 7)));
      relic.set(this.glow[i], i);
    }
    // The wind chest fills while a chord is held, and the whole thing starts to pull upward.
    this.breath = (this.breath ?? 0) + ((frame.held ? 1 : 0) - (this.breath ?? 0)) * (1 - Math.exp(-dt * (frame.held ? 3 : 14)));
    relic.bellows.scale.y = 0.55 + this.breath * 1.0 + 0.04 * Math.sin(this.clock * 3);
    const j = frame.reduced ? 0.3 : 1;
    this.stage.position.x += Math.sin(this.clock * 71) * 0.0028 * shake * j;
    this.stage.position.y += (Math.sin(this.clock * 83) * 0.0028 + 0.018) * shake * j;
    this.stage.rotateX(0.05 * shake);
  }

  _saw(dt, frame) {
    const speed = this.away ? 0 : frame.grind ? 46 : 3.5 + 5 * frame.level;
    this.rate = (this.rate ?? 0) + (speed - (this.rate ?? 0)) * (1 - Math.exp(-dt * 7));
    this.spin = (this.spin + this.rate * dt) % (Math.PI * 2);
    this.relic.rotor.rotation.z = -this.spin;
    this.relic.root.visible = !this.away;
    this.relic.set(frame.grind ? 2 : 0.8 + frame.level * 0.26);
    if (frame.grind && !frame.reduced) { this.stage.position.x += Math.sin(this.clock * 97) * 0.004; this.stage.position.y += Math.sin(this.clock * 113) * 0.004; }
  }

  _censer(dt, frame) {
    this._pendulum(dt, 26, 1.5, 30);
    const { pot, chain, ring } = this.relic, s = this.swing, reach = SHORT;
    ring.position.set(0, 0, 0);
    const taut = frame.tether;
    if (taut) {
      // It is out there on its chain: the chain goes to it and the pot is not in the hands.
      pot.visible = false;
      _x.copy(taut).applyMatrix4(_m.copy(this.stage.matrixWorld).invert());
      const n = _x.length() || 1, d = Math.min(n, 5);
      hangChain(chain, 0, -0.03, 0, _x.x / n * d, _x.y / n * d, _x.z / n * d, 0);
      return;
    }
    pot.visible = !frame.empty;
    pot.scale.setScalar(POT);
    _q.copy(this.stage.quaternion).invert();
    _y.set(Math.sin(s.x), -Math.cos(s.x) * Math.cos(s.z), Math.sin(s.z)).normalize();
    // In the wind-up the pot flies out along the arm instead of hanging.
    if (this.playing === 'throw') _y.lerp(_x.set(-0.1, 0.35, -1), smooth((this.move.t - 0.05) / 0.1)).normalize();
    _y.applyQuaternion(_q);
    const long = frame.empty ? 0.2 : reach - 0.17;
    hangChain(chain, 0, -0.03, 0, _y.x * long, -0.03 + _y.y * long, _y.z * long, 0);
    pot.position.set(_y.x * reach, _y.y * reach, _y.z * reach);
    pot.quaternion.setFromUnitVectors(_x.set(0, -1, 0), _y);
    this.relic.set(1.1 + 0.35 * Math.sin(this.clock * 5.3) * Math.sin(this.clock * 3.1));
  }

  dispose() {
    this.layer?.clear();
    this.arms.dispose();
    for (const relic of this.relics.values()) relic.dispose();
    this.relics.clear();
    this.box.dispose();
    for (const material of this.plain) material.dispose();
    this.root.removeFromParent();
  }
}

export const RELIC_MOVES = Object.freeze(Object.fromEntries(Object.keys(RELICS).map(id => [id, Object.keys(RIGS[id].moves)])));
