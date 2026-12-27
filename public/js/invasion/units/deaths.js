/**
 * How an Iron Choir unit goes down, and what stays of it.
 *
 * The `death` effect says what killed it: { dir (world yaw the blow pushes towards, or null), cause, over, zone }.
 *   ragdoll  light and medium units shot dead: the parts stay joined, the shot throws the body, it folds and
 *            comes to rest where it falls. A limb or head that took the killing hit comes off.
 *   burst    overkill, a blast or an opened core: no pose at all, the unit flies apart away from the blow
 *   crush    run over or stepped on: pressed flat
 *   pose     heavy and siege units, flyers in the air, and everything beyond the ragdoll budget: the model's DYING
 *            pose. A big one loses parts to secondary blasts on the way down (`stages`) and bursts at the end;
 *            its length is fixed by DEATH_S, because the server piles up its rubble on that clock.
 * A unit that just disappears ('fade') dissolves. An effect without a cause (power-down) plays the pose and drops.
 *
 * Wrecks are bodies of rigid.js. When a wreck's time is up its biggest parts become scrap, for light units too:
 * bodies that stay until SCRAP_CAP newer ones came, fall into craters and jump when a blast hits them. What lies
 * still and has cooled is parked in the field (field.js) and costs neither work nor uploads.
 * What the player sees besides the parts is the sink's business (view.fx, fx/death-fx.js).
 */
import * as THREE from '../../vendor/three.module.js';
import { INVASION_RULES } from '../../../../shared/invasion/rules.js';
import { UNIT_STATE, isAscended } from '../../../../shared/invasion/wire.js';
import { RigidField, RIGID } from './rigid.js';
import { BATTLE } from './battle-damage.js';
import { stepMotion } from './motion.js';
import { byLoad } from '../../engine/load-level.js';

/** Added to the scorch channel of an ascended unit's instances (see createUnitMaterial). */
export const ELITE_FLAG = 2;
/** Tongues of flame a second on a dying boss. */
const BLAZE_PER_S = 40;
const _skin = { x: 0, y: 0, z: 0, nx: 0, ny: 0, nz: 0 };
/** Seconds the DYING pose plays before the unit breaks apart, by unit id (a model's `deathTime` wins). */
const DEATH_S = {
  mite: 1.05, acolyte: 1.35, scythe: 1.35, moth: 1, hound: 1.25, warden: 1.35, cantor: 1.5, deacon: 1.4,
  bellringer: 1.4, stilt: 1.75, censer: 1.6, sexton: 1.75, plowshare: 1.7, abbot: 1.6, organist: 2.3,
  matins: 2, pallbearer: 2.2, gargoyle: 1.2, clapper: .8, aerodrome: 3, vesper: 1.6, seraph: 1.5, ark: 2.4, cathedral: 6, candle: 0.6, zealot: 1.2,
};
const DEATH_DEFAULT_S = 1;
/** Deaths animating at once; beyond this a unit breaks apart immediately. */
const DYING_CAP = 64;
/** A unit presented as DYING for longer than this played its death alive (api.crash) and breaks on arrival. */
const CRASHED_MS = 250;
const FALL_CAP_S = 4;
const FADE_S = 0.55;

export const DEATHS = Object.freeze({
  burstOver: 0.5, blastOver: 0.12, coreOver: 0.12,  // overkill (share of full health) that bursts a small unit
  bigBurstOver: 0.8,
  ragdolls: 18,                                     // folding at once; more play the pose
  ragdollRange: 90,
  wrecks: 44, bodies: 620,                          // over the field; the oldest wrecks end early
  life: Object.freeze({ small: 16, big: 13, piece: 9 }),
  tail: 1.3,
});
/** Pieces of scrap on the field. */
export const SCRAP_CAP = 170;
const SCRAP_FAR = 180, SCRAP_LOD = 0.0055, SCRAP_GLOW = 0.04;
const COOL_S = 1.3;

const smooth = x => { const t = x < 0 ? 0 : x > 1 ? 1 : x; return t * t * (3 - 2 * t); };
const spread = r => (Math.random() * 2 - 1) * r;
export const isSmall = def => (def.armor === 'light' || def.armor === 'medium') && def.cost < INVASION_RULES.director.heavyCost;

const _m = new THREE.Matrix4(), _squash = new THREE.Matrix4(), _v = new THREE.Vector3();

/** How a unit dies: 'ragdoll' | 'burst' | 'crush' | 'pose'. `air` = metres above the ground. */
export function deathStyle(def, impact, { air = 0, weak = false } = {}) {
  const cause = impact?.cause;
  if (!cause || def.boss) return 'pose';
  const over = impact.over || 0;
  if (!isSmall(def)) return over >= DEATHS.bigBurstOver ? 'burst' : 'pose';
  if (cause === 'crush') return air > 1.5 ? 'burst' : 'crush';
  if (over >= DEATHS.burstOver || (cause === 'blast' && over >= DEATHS.blastOver) || (weak && cause !== 'fire' && over >= DEATHS.coreOver)) return 'burst';
  return def.nav === 'air' && air > 1.5 ? 'pose' : 'ragdoll';
}

export class Deaths {
  constructor(view, planeAt) {
    this.view = view;
    this.rigid = new RigidField(planeAt);
    this.dying = new Map();
    this.wrecks = [];
    this.scrap = [];
    /** The scrap by the wreck it came from: those pieces are drawn together. */
    this.heaps = [];
    this.bounces = 0;
    this.piece = null;       // how the parts of the next `only` wreck fly
    /** Set by an extra: unit => { life, step(unit, t, dt) } flies the dying unit about for `life` s before it breaks, or null. */
    this.path = null;
    this.rigid.onBounce = (body, speed) => {
      if (body.radius < 0.32 || this.bounces >= 3 || !this.view.fx) return;
      this.bounces++;
      this.view.fx.bounce(body, speed);
    };
  }

  /** A `death` effect on a unit. `impact` { dir, cause, over, zone } or null. */
  start(unit, impact) {
    const { view } = this, type = unit.type, def = unit.def;
    // Its own module stages the end (extras/airship/).
    if (def.ownWreck) { view.ownWreck?.(unit); return; }
    const fate = unit.fate = { how: 'pose', cause: impact?.cause ?? null, over: impact?.over ?? 0, zone: impact?.zone ?? null, dx: 0, dz: 0, limb: -1 };
    if (Number.isFinite(impact?.dir)) { fate.dx = -Math.sin(impact.dir); fate.dz = -Math.cos(impact.dir); }
    if (!type) return;
    const ground = view.groundAt ? view.groundAt(unit.x, unit.y, unit.z) : unit.y;
    fate.ground = ground;
    const known = unit.present && !type.poseFailed;
    const crashed = unit.state === UNIT_STATE.DYING && view.now - unit.stateSince > CRASHED_MS;
    const path = known && !crashed ? this.path?.(unit) ?? null : null;
    let how = path ? 'pose' : known && !crashed ? deathStyle(def, impact, { air: unit.y - ground, weak: !!def.zones.find(z => z.id === fate.zone)?.weak }) : 'burst';
    if (how === 'ragdoll' && (!this._room() || !(unit.dist < DEATHS.ragdollRange) || !unit.visible)) how = 'pose';
    fate.how = how;
    unit.hold = null;
    unit.hp = 0;
    if (how !== 'crush') fate.limb = type.limbOf(fate.zone);
    view.fx?.death(unit, fate);
    if (how === 'pose' && this._pose(unit, path)) return;
    if (how === 'pose') fate.how = 'burst';
    view._wreck(unit, 'wreck');
  }

  _room() {
    let folding = 0;
    for (const wreck of this.wrecks) if (wreck.folding && wreck.age < 3) folding++;
    return folding < byLoad(DEATHS.ragdolls, 12, 8, 5) && this.rigid.awake.length < RIGID.active - 40;
  }

  /** Start the death animation of a presented unit. False if it has to break apart at once. */
  _pose(unit, path = null) {
    const { view } = this, type = unit.type, fate = unit.fate;
    if (this.dying.size >= DYING_CAP) return false;
    const t = unit.state === UNIT_STATE.DYING ? Math.max(0, (view.now - unit.stateSince) / 1000) : 0;
    const life = path?.life ?? type.model.deathTime ?? DEATH_S[unit.def.id] ?? DEATH_DEFAULT_S;
    if (!(life > t)) return false;
    const air = unit.def.nav === 'air';
    const falls = !path && unit.y - fate.ground > (air ? 0.3 : 0.9);
    const shove = fate.cause && !unit.def.boss ? 0.9 : 0;
    const keep = falls ? 0.8 : 0.55;
    unit.die = { t, life, path, ground: fate.ground, falls, air, landed: null, vy: falls ? Math.min(0, unit.vy) : 0, look: 0,
      vx: (unit.vx || 0) * keep + fate.dx * shove, vz: (unit.vz || 0) * keep + fate.dz * shove, stages: this._stages(unit, life), next: 0 };
    if (!path && shove && (fate.dx || fate.dz)) unit.tilt = { x: fate.dz, z: -fate.dx, a: 0 };
    unit.state = UNIT_STATE.DYING;
    unit.speed = 0;
    unit.vy = unit.die.vy;
    this.dying.set(unit.n, unit);
    return true;
  }

  /** Seconds at which a big unit loses a part to a secondary blast, closer and closer together. */
  _stages(unit, life) {
    const def = unit.def;
    if (isSmall(def) || !unit.fate.cause) return null;
    const count = def.boss ? 9 : def.armor === 'siege' ? 5 : 3, out = [];
    for (let i = 0; i < count; i++) out.push(life * (0.12 + 0.8 * (1 - (1 - (i + 0.5) / count) ** 1.5)));
    return out;
  }

  update(dt, rt, t, camera) {
    this.bounces = 0;
    if (this.dying.size) this._updateDying(dt, rt, t, camera);
    this.rigid.step(dt);
    this._updateWrecks(dt, camera);
    if (this.heaps.length) this._updateScrap(camera);
  }

  /** Pose and draw the units playing their death; the finished ones become wrecks. */
  _updateDying(dt, rt, t, camera) {
    const { view } = this;
    for (const unit of this.dying.values()) {
      const die = unit.die, type = unit.type, fate = unit.fate;
      die.t += dt;
      let end = die.life;
      if (die.path) die.path.step(unit, die.t, dt);
      else if (die.vx || die.vz) {
        unit.x += die.vx * dt; unit.z += die.vz * dt;
        if (!die.falls || die.landed !== null) { const k = Math.exp(-dt * 4.5); die.vx *= k; die.vz *= k; }
        else if (view.groundAt && (die.look -= dt) <= 0) { die.look = 0.12; die.ground = Math.min(unit.y, view.groundAt(unit.x, unit.y, unit.z)); }
      }
      if (die.falls) {
        if (die.landed === null) {
          die.vy -= RIGID.gravity * this.rigid.pull * dt;
          unit.y = Math.max(die.ground, unit.y + die.vy * dt);
          unit.vy = die.vy;
          if (unit.y <= die.ground) { die.landed = die.t; unit.vy = 0; }
        }
        // A flyer spins all the way down and bursts on the ground; a walker also gets to finish its collapse.
        if (die.landed === null) end = FALL_CAP_S;
        else end = die.air ? die.landed + (isSmall(unit.def) ? 0 : 0.12) : Math.max(die.life, die.landed + 0.5);
      }
      if (die.t >= end) {
        this.dying.delete(unit.n);
        fate.ground = die.ground;
        fate.how = !isSmall(unit.def) ? 'final' : die.air || die.path ? 'burst' : 'settle';
        if (die.air) { fate.over = Math.max(fate.over, 0.35); unit.vx = die.vx; unit.vz = die.vz; }
        else unit.vx = unit.vz = 0;
        unit.vy = 0;
        view.fx?.end(unit, fate);
        view._wreck(unit, 'wreck');
        continue;
      }
      if (unit.tilt && !die.path) unit.tilt.a = 0.13 * smooth(die.t / 0.4);
      const stage = die.stages && die.next < die.stages.length && die.t >= die.stages[die.next];
      const seen = view.inSight(unit, camera, unit.def.height * 0.4);
      if (!seen && !stage) continue;
      const u = view._input(unit, rt, unit.dist);
      stepMotion(unit, u, dt);
      type.evaluate(view.poser, u, t, unit.x, unit.y, unit.z, unit.yaw, unit.scale || 1);
      type.posed = unit; type.posedAt = view.frame;
      if (stage) { die.next++; this._stage(unit, type, die.next, die.stages.length); }
      if (!seen) continue;
      const charred = fate.cause === 'fire' ? 1 : 0.55, k = smooth(die.t / die.life);
      const flash = u.hitTime < 0.16 ? (1 - u.hitTime / 0.16) * 0.75 : 0;
      const scorch = Math.max(0.28 + (charred - 0.28) * k, type.scorch) + (isAscended(unit) ? ELITE_FLAG : 0);
      const { field } = view, count = type.parts.length, at = field.open(count);
      if (at >= 0) {
        for (let i = 0; i < count; i++) {
          if (type.hidden[i] || unit.broken?.has(i)) field.none(at + i);
          else field.part(at + i, type.world[i].elements, flash, view.poser.all * view.poser.g[i], 0, scorch);
        }
        field.show(type, at, unit.x, unit.y + unit.def.height / 2, unit.z, type.cullRadius * (unit.scale || 1), unit.dist - unit.def.radius, unit.scale || 1);
      }
      if (unit.marks) view.damage.draw(unit, type, dt, unit.dist, 1.1);
      if (unit.def.boss && die.next > 0) this._blaze(unit, type, die, dt);
      view.runFrame(unit, type, u, dt);
    }
  }

  /** A dying boss burns: every stage lights one more of its big parts, which then flames until it breaks apart. */
  _blaze(unit, type, die, dt) {
    die.blaze = (die.blaze ?? 0) + dt * BLAZE_PER_S;
    const big = type.bySize.filter(i => !type.hidden[i] && !unit.broken?.has(i));
    for (; die.blaze >= 1 && big.length; die.blaze--) {
      const i = big[Math.floor(Math.random() * Math.min(big.length, die.next + 1))], box = type.parts[i].geometry.boundingBox;
      // On the skin: a flame inside the hull is not seen.
      type.surfaceNear(i, box.min.x + (box.max.x - box.min.x) * Math.random(), box.min.y + (box.max.y - box.min.y) * (0.4 + 0.6 * Math.random()),
        box.min.z + (box.max.z - box.min.z) * Math.random(), _skin);
      const at = _v.set(_skin.x + _skin.nx * 0.5, _skin.y + _skin.ny * 0.5, _skin.z + _skin.nz * 0.5).applyMatrix4(type.world[i]);
      this.view.fx?.blaze?.(at.x, at.y, at.z, Math.min(3.2, Math.sqrt(unit.def.height)) * (0.6 + 0.4 * die.next / die.stages.length));
    }
  }

  /** One secondary blast: a part of the hull goes, and takes what hangs on it along. */
  _stage(unit, type, k, of) {
    const trunk = type.parts[type.trunk].radius, most = trunk * (unit.def.boss ? 0.4 : 0.75);
    const list = [];
    type.parts.forEach((part, i) => {
      if (i !== type.trunk && !part.ghost && part.radius < most && part.radius > trunk * 0.08 && !type.hidden[i] && !unit.broken?.has(i)) list.push(i);
    });
    const i = list.length ? list[Math.floor(Math.random() * list.length)] : type.trunk;
    const at = _v.copy(type.parts[i].centre).applyMatrix4(type.world[i]);
    const x = at.x, y = at.y, z = at.z;
    if (list.length) this.drop(unit, type, i, 5 + 2.5 * k / of);
    this.view.fx?.stage(unit, x, y, z, k / of);
  }

  /** Tear part `i` with everything on it off the unit, out of the pose that is in type.world. */
  drop(unit, type, i, speed) {
    const list = type.branch(i).filter(k => !type.hidden[k] && !unit.broken?.has(k));
    unit.broken ??= new Set();
    if (list.length) {
      this.piece = { speed };
      this._make(unit, type, list, true);
      this.piece = null;
    }
    for (const k of type.branch(i)) unit.broken.add(k);
  }

  /** Freeze a unit's current pose into a wreck (`mode` 'wreck') or a short dissolve ('fade'); `only` = these parts. */
  wreck(unit, mode, only = null) {
    const { view } = this, type = unit.type;
    if (!type) return;
    const u = view._input(unit, view.now, 0);
    type.evaluate(view.poser, u, (view.now / 1000) % 3600, unit.x, unit.y, unit.z, unit.yaw, unit.scale || 1);
    if (!only) view.damage.resolve(unit, type);
    const list = [];
    for (let i = 0; i < type.parts.length; i++) if (!type.hidden[i] && (only ? only.has(i) : !unit.broken?.has(i))) list.push(i);
    if (mode === 'fade') this._fade(unit, type, list);
    else this._make(unit, type, list, !!only);
  }

  _add(wreck) {
    if (wreck.parts.length) this.wrecks.push(wreck);
    // Too much on the field: the oldest go to their tail.
    let bodies = 0;
    for (let w = this.wrecks.length - 1, n = 0; w >= 0; w--) {
      const old = this.wrecks[w];
      bodies += old.parts.length;
      if (++n > byLoad(DEATHS.wrecks, 32, 22, 14) || bodies > byLoad(DEATHS.bodies, 420, 260, 160)) old.life = Math.min(old.life, old.age + DEATHS.tail);
    }
  }

  _fade(unit, type, list) {
    this._add({ type, mode: 'fade', elite: isAscended(unit), size: unit.scale || 1, block: -1, x: unit.x, y: unit.y + unit.def.height / 2, z: unit.z, radius: unit.def.height + unit.def.radius * 2,
      parts: list.map(i => ({ i, matrix: type.world[i].clone() })), age: 0, life: FADE_S });
  }

  /** Bodies out of the pose in type.world. A `piece` flies off a unit that is still there. */
  _make(unit, type, list, piece) {
    const { rigid, view } = this, def = unit.def, size = unit.scale || 1, small = isSmall(def);
    const fate = unit.fate ?? { how: 'piece', cause: 'bullet', over: 0, dx: 0, dz: 0, limb: -1, ground: view.groundAt ? view.groundAt(unit.x, unit.y, unit.z) : unit.y };
    const how = piece ? 'piece' : fate.how;
    const elite = isAscended(unit);
    // A crowded field: only the parts that carry the picture.
    const crowded = rigid.awake.length > RIGID.active * 0.75;
    const byIndex = new Map(), parts = [];
    for (const i of list) {
      const part = type.parts[i];
      if (part.ghost || (!piece && type.model.shatters?.includes(part.name)) || (crowded && list.length > 5 && type.bySize.indexOf(i) > 4)) continue;
      const b = rigid.add(part.geometry.boundingBox, type.world[i], fate.ground ?? unit.y);
      b.type = type; b.i = i; b.size = part.radius * size;
      b.lit = how === 'burst' || piece ? 1 : Math.min(1, view.poser.all * view.poser.g[i]);
      b.burn = unit.burn ? unit.burn[i] : 0;
      b.marks = null;
      if (unit.marks) for (const mark of unit.marks) if (mark.i === i) (b.marks ??= []).push(mark);
      byIndex.set(i, b);
      parts.push(b);
    }
    if (!parts.length) return;
    const wreck = { type, parts, mode: 'wreck', how, cause: fate.cause, elite, size, x: unit.x, y: unit.y + def.height / 2, z: unit.z,
      radius: def.height + def.radius * 2 + 14, age: 0, block: -1, folding: false, trail: null, trailAt: 0, burning: 0,
      life: piece ? DEATHS.life.piece : small ? DEATHS.life.small : DEATHS.life.big,
      // What it looks like when it has cooled down: a shot body keeps its colour, fire leaves charcoal.
      from: how === 'burst' || piece ? 0.2 : fate.cause === 'fire' ? 0.75 : 0.45,
      soot: fate.cause === 'fire' ? 1 : fate.cause === 'blast' || !small ? 0.86 : how === 'burst' ? 0.72 : how === 'piece' ? 0.6 : 0.62,
      flash: how === 'burst' ? 1 : how === 'final' ? 0.35 : piece ? 0.7 : 0 };
    if (piece) this._throwPiece(unit, parts, byIndex, type);
    else if (how === 'crush') this._flatten(unit, wreck, fate);
    else if (how === 'ragdoll' || how === 'settle') this._fold(unit, wreck, byIndex, fate);
    else this._burst(unit, wreck, byIndex, fate, how === 'final');
    this._choose(parts, piece);
    if (fate.cause === 'fire' && !piece) wreck.burning = small ? 5 : 9;
    this._add(wreck);
  }

  _join(wreck, byIndex, holds) {
    const type = wreck.type, matrix = _m;
    for (const b of wreck.parts) {
      const parent = byIndex.get(type.joinedTo(b.i));
      if (!parent || !holds(b.i)) continue;
      const pivot = type.parts[b.i].pivot;
      matrix.copy(type.world[b.i]);
      _v.set(pivot[0], pivot[1], pivot[2]).applyMatrix4(matrix);
      this.rigid.joint(parent, b, _v.x, _v.y, _v.z);
    }
  }

  /** Joined at every pivot, thrown along the shot from where it struck. */
  _fold(unit, wreck, byIndex, fate) {
    const def = unit.def, thrown = fate.how === 'ragdoll', h = def.height;
    wreck.folding = true;
    this._join(wreck, byIndex, i => i !== fate.limb);
    const limb = fate.limb >= 0 && thrown ? new Set(wreck.type.branch(fate.limb)) : null;
    const blast = fate.cause === 'blast', heavy = def.armor === 'medium' ? 0.7 : 1;
    const push = !thrown || fate.cause === 'fire' ? 0.3 : (2.5 + 3.4 * Math.min(1, fate.over)) * heavy * (blast ? 1.6 : 1);
    const lift = !thrown || fate.cause === 'fire' ? 0 : (blast ? 3.4 : 0.9) * heavy;
    const twist = spread(1.6);
    const struck = byIndex.get(unit.hitPart ?? -1);
    for (const b of wreck.parts) {
      // The upper body takes the shot, the feet stay behind: it goes over instead of sliding away.
      const k = blast ? 1 : 0.25 + 1.15 * Math.max(0, Math.min(1, (b.y - unit.y) / h));
      b.push((unit.vx || 0) * 0.9 + fate.dx * push * k, (thrown ? Math.min(0, unit.vy || 0) : 0) + lift, (unit.vz || 0) * 0.9 + fate.dz * push * k);
      b.wy += twist;
      if (limb?.has(b.i)) {
        b.push(fate.dx * 3.2 + spread(1.4), 2.6 + Math.random() * 1.6, fate.dz * 3.2 + spread(1.4));
        b.wx += spread(9); b.wz += spread(9);
      }
    }
    if (struck && thrown && !limb?.has(struck.i)) struck.push(fate.dx * push * 1.4, 0.4, fate.dz * push * 1.4, spread(0.05), 0.05, spread(0.05));
  }

  /** Apart at once, away from the blow. Some limbs hold together. */
  _burst(unit, wreck, byIndex, fate, final) {
    const def = unit.def, h = def.height, over = Math.min(2.5, fate.over), big = Math.sqrt(Math.max(1, h / 2));
    const small = isSmall(def), force = small ? (def.armor === 'medium' ? 4.2 : 5) + 2.6 * over : (3.4 + 1.6 * over) * Math.min(1.6, big);
    const hold = final ? 0.35 : Math.max(0.12, 0.55 - 0.3 * over), trunk = wreck.type.trunk;
    this._join(wreck, byIndex, i => i !== fate.limb && wreck.type.joinedTo(i) !== trunk ? Math.random() < hold + 0.25 : Math.random() < hold * 0.5);
    // Seen from the parts the blast sits low and on the side the blow came from.
    const ox = unit.x - fate.dx * (def.radius + 0.4), oy = unit.y + h * 0.22, oz = unit.z - fate.dz * (def.radius + 0.4);
    const along = final ? 0.6 : fate.cause === 'blast' ? 0.45 : 0.75;
    const carry = final ? 0.3 : 0.85;
    for (const b of wreck.parts) {
      let x = b.x - ox, y = b.y - oy, z = b.z - oz;
      const l = Math.hypot(x, y, z) || 1, s = force * (0.55 + Math.random() * 0.75) / Math.max(0.75, Math.sqrt(b.radius / (0.3 * big)));
      x /= l; y /= l; z /= l;
      b.push((unit.vx || 0) * carry + (x + fate.dx * along) * s + spread(0.9), Math.min(0, unit.vy || 0) * 0.3 + Math.max(0.15, y) * s * 0.75 + (0.9 + Math.random() * 2) * big * (final ? 0.7 : 1),
        (unit.vz || 0) * carry + (z + fate.dz * along) * s + spread(0.9));
      const spin = Math.min(13, 4.5 / Math.max(0.35, b.radius));
      b.wx += spread(spin); b.wy += spread(spin); b.wz += spread(spin);
    }
    wreck.trail = wreck.parts.slice().sort((a, b) => b.radius - a.radius).slice(0, small ? 2 : 4);
  }

  _throwPiece(unit, parts, byIndex, type) {
    const speed = this.piece?.speed ?? 3.4, h = unit.def.height, trunk = parts.reduce((a, b) => (b.radius > a.radius ? b : a));
    let x = trunk.x - unit.x, z = trunk.z - unit.z;
    const l = Math.hypot(x, z) || 1, up = 1.4 + 0.3 * speed + Math.min(2, h * 0.12);
    x = x / l * speed * (0.6 + Math.random() * 0.5) + spread(1); z = z / l * speed * (0.6 + Math.random() * 0.5) + spread(1);
    const spin = Math.min(9, 3.4 / Math.max(0.3, trunk.radius)), wx = spread(spin), wy = spread(spin), wz = spread(spin);
    for (const b of parts) {
      b.push(x + (unit.vx || 0) * 0.8, up * (0.8 + Math.random() * 0.4), z + (unit.vz || 0) * 0.8);
      b.wx += wx; b.wy += wy; b.wz += wz;
      const parent = byIndex.get(type.parts[b.i].parent);
      if (!parent) continue;
      const pivot = type.parts[b.i].pivot;
      _v.set(pivot[0], pivot[1], pivot[2]).applyMatrix4(type.world[b.i]);
      this.rigid.joint(parent, b, _v.x, _v.y, _v.z);
    }
  }

  /** Pressed into the ground: the pose keeps its outline and loses its height. */
  _flatten(unit, wreck, fate) {
    const ground = fate.ground ?? unit.y;
    wreck.squash = { x: unit.x, y: ground + 0.02, z: unit.z, from: wreck.parts.map(b => b.matrix.clone()) };
    this._squash(wreck, 1);
    for (const b of wreck.parts) this.rigid.flatten(b, b.matrix);
    this._squash(wreck, 0);
  }

  _squash(wreck, k) {
    const { x, y, z, from } = wreck.squash, wide = 1 + 0.32 * k, high = 1 - 0.91 * k;
    _squash.makeScale(wide, high, wide).setPosition(x * (1 - wide), y * (1 - high), z * (1 - wide));
    wreck.parts.forEach((b, i) => b.matrix.multiplyMatrices(_squash, from[i]));
    if (k < 1) return;
    wreck.parts.forEach((b, i) => { if (b.flat) b.matrix.elements[13] = b.flat.elements[13]; });
  }

  /** Which parts stay as scrap (UnitType.scrap). */
  _choose(parts, piece) {
    const { scrap, scrapKeep } = parts[0].type;
    const list = parts.filter(b => scrap.has(b.i)).sort((a, b) => b.radius - a.radius);
    for (const b of list.slice(0, piece ? 1 : scrapKeep)) b.scrap = true;
  }

  _updateWrecks(dt, camera) {
    const { view } = this;
    for (let w = this.wrecks.length - 1; w >= 0; w--) {
      const wreck = this.wrecks[w];
      wreck.age += dt;
      if (wreck.age >= wreck.life) { this._settle(wreck); this.wrecks.splice(w, 1); continue; }
      const dist = view.sight(wreck.x, wreck.y, wreck.z, wreck.radius, camera);
      if (wreck.mode === 'fade') {
        if (dist < 0) continue;
        const dissolve = wreck.age / wreck.life, { field } = view, count = wreck.type.parts.length, at = field.open(count);
        if (at < 0) continue;
        for (let i = 0; i < count; i++) field.none(at + i);
        for (const p of wreck.parts) field.part(at + p.i, p.matrix.elements, 0, 1, dissolve, wreck.elite ? ELITE_FLAG : 0);
        field.show(wreck.type, at, wreck.x, wreck.y, wreck.z, wreck.radius, dist, wreck.size);
        continue;
      }
      if (wreck.squash) {
        this._squash(wreck, smooth(wreck.age / 0.12));
        if (wreck.age > 0.13) wreck.squash = null;
      }
      this._smoke(wreck, dt, dist);
      if (dist < 0) continue;
      // It lies still, has cooled down and does not dissolve yet: nothing to work out.
      const parked = wreck.age > (wreck.cause === 'fire' ? 2.5 : COOL_S) && wreck.age < wreck.life - DEATHS.tail && !wreck.squash && this._still(wreck.parts);
      const heat = Math.max(0, 1 - wreck.age / BATTLE.corpseSeconds);
      if (!parked || wreck.block < 0) {
        const dissolve = Math.max(0, (wreck.age - (wreck.life - DEATHS.tail)) / DEATHS.tail), { dark } = wreck;
        const cooled = smooth(wreck.age / (wreck.cause === 'fire' ? 2.5 : 0.7));
        const soot = Math.max(wreck.from + (wreck.soot - wreck.from) * cooled, dark ? dark.scorch : 0);
        // The core stutters and goes out.
        const glow = dark ? dark.glow : Math.max(0.04, 1 - wreck.age / COOL_S) * (wreck.folding && wreck.age < COOL_S ? 0.55 + 0.45 * Math.sin(wreck.age * 47) * Math.sin(wreck.age * 19) : 1);
        const flash = dark ? 0 : Math.max(0, 0.9 - wreck.age * 5) * wreck.flash;
        for (const b of wreck.parts) b.soot = Math.min(1, soot + b.burn * 0.4);
        this._place(wreck, wreck.parts, parked, flash, glow, dissolve, wreck.elite ? ELITE_FLAG : 0);
      }
      if (wreck.at >= 0) view.field.show(wreck.type, wreck.at, wreck.x, wreck.y, wreck.z, wreck.radius - 8, dist - 4, wreck.size);
      if (dist < 60) for (const b of wreck.parts) if (b.marks) view.damage.drawOn(b, heat * 1.2, b.scrap ? 0 : Math.max(0, (wreck.age - (wreck.life - DEATHS.tail)) / DEATHS.tail));
    }
  }

  /** Do all of these bodies lie where they lay? */
  _still(bodies) {
    let still = true;
    for (const b of bodies) {
      if (!b.rest || b.shifted) still = false;
      b.shifted = false;
    }
    return still;
  }

  /** Write bodies of one unit into the field: into a block that stays when they lie still, else for this frame. `it.at` is where. */
  _place(it, bodies, parked, flash, glow, dissolve, flag) {
    const { field } = this.view, count = it.type.parts.length;
    if (parked && it.block < 0) it.block = field.park();
    if (!parked && it.block >= 0) { field.release(it.block); it.block = -1; }
    const at = it.at = it.block >= 0 ? field.at(it.block) : field.open(count);
    if (at < 0) return;
    for (let i = 0; i < count; i++) field.none(at + i);
    for (const b of bodies) field.part(at + b.i, b.matrix.elements, flash, glow * b.lit, b.scrap ? 0 : dissolve, b.soot + flag);
    if (it.block >= 0) field.parked(it.block, count);
  }

  /** Smoke behind flying parts, flames on a burning body. */
  _smoke(wreck, dt, dist) {
    const fx = this.view.fx;
    if (!fx || dist > 110 || (!wreck.trail && !wreck.burning)) return;
    wreck.trailAt -= dt;
    if (wreck.trailAt > 0) return;
    wreck.trailAt = 0.08;
    if (wreck.trail) {
      for (const b of wreck.trail) if (!b.rest && !b.touching) fx.trail(b, wreck.size);
      if (wreck.age > 1.4) wreck.trail = null;
    }
    if (wreck.burning && dist >= 0) {
      if (wreck.age > wreck.burning) wreck.burning = 0;
      else fx.flame(wreck.parts[Math.floor(Math.random() * Math.min(4, wreck.parts.length))], 1 - wreck.age / wreck.burning);
    }
  }

  /** A wreck is over: its scrap stays where it lies. */
  _settle(wreck) {
    if (wreck.mode !== 'wreck') return;
    const parts = [];
    for (const b of wreck.parts) {
      if (!b.scrap) { this.rigid.remove(b); continue; }
      b.soot = (b.soot ?? wreck.soot) + (wreck.elite ? ELITE_FLAG : 0);
      b.marks = null;
      parts.push(b);
      this.scrap.push(b);
    }
    if (parts.length) this.heaps.push({ type: wreck.type, parts, size: wreck.size, block: wreck.block, at: -1, fresh: true, x: 0, y: 0, z: 0, radius: 0, big: 0 });
    else this.view.field.release(wreck.block);
    const extra = this.scrap.length - byLoad(SCRAP_CAP, 120, 70, 40);
    if (extra > 0) for (const b of this.scrap.splice(0, extra)) this.rigid.remove(b);
  }

  /** Soldiers shovelled the ground around (x, z) clear: the pieces lying there go, a wreck still burning there leaves none. */
  sweep(x, z, r) {
    const near = b => Math.hypot(b.x - x, b.z - z) < r;
    let kept = 0;
    for (const b of this.scrap) {
      if (near(b)) this.rigid.remove(b);
      else this.scrap[kept++] = b;
    }
    this.scrap.length = kept;
    for (const wreck of this.wrecks) {
      if (wreck.mode !== 'wreck' || !wreck.parts.some(near)) continue;
      for (const b of wreck.parts) if (near(b)) b.scrap = false;
      wreck.life = Math.min(wreck.life, wreck.age + DEATHS.tail);
    }
  }

  _updateScrap(camera) {
    const { view } = this;
    let kept = 0;
    for (const heap of this.heaps) {
      const { parts } = heap;
      if (parts.some(b => b.gone)) {
        heap.parts = parts.filter(b => !b.gone);
        heap.fresh = true;
        if (!heap.parts.length) { view.field.release(heap.block); continue; }
      }
      this.heaps[kept++] = heap;
      const still = this._still(heap.parts);
      if (heap.fresh || !still) this._bound(heap);
      const dist = view.sight(heap.x, heap.y, heap.z, heap.radius, camera);
      if (!still) heap.fresh = true;
      if (dist < 0 || dist > SCRAP_FAR || heap.big < dist * SCRAP_LOD) continue;
      if (heap.fresh || heap.block < 0) this._place(heap, heap.parts, still, 0, SCRAP_GLOW, 0, 0);
      if (still) heap.fresh = false;
      if (heap.at >= 0) view.field.show(heap.type, heap.at, heap.x, heap.y, heap.z, heap.radius, dist, heap.size, true);
    }
    this.heaps.length = kept;
  }

  /** The sphere around a heap's pieces, and its biggest one. */
  _bound(heap) {
    let x = 0, y = 0, z = 0;
    const { parts } = heap;
    for (const b of parts) { x += b.x; y += b.y; z += b.z; }
    heap.x = x /= parts.length; heap.y = y /= parts.length; heap.z = z /= parts.length;
    heap.radius = heap.big = 0;
    for (const b of parts) {
      heap.radius = Math.max(heap.radius, Math.hypot(b.x - x, b.y - y, b.z - z) + b.radius);
      heap.big = Math.max(heap.big, b.size);
    }
  }

  clear() {
    this.dying.clear();
    this.wrecks.length = this.scrap.length = this.heaps.length = 0;
    this.rigid.clear();
  }
}
