// The duck-typed combat body of one unit. Weapons, projectiles, fire and
// vehicles treat it like a player body (server/sim/context.js yields it into
// `targets`); damage lands in UnitSystem.damage().

const HISTORY_SAMPLES = 30;
const FIRE_KEYS = /flame|molotov|burn|lava/i;
const EXPLOSIVE_KEYS = /frag|limpet|claymore|pulse|rocket|atmine|fpv|mortar|shell|bomb|missile|stinger|collapse|tank|artillery|airstrike|lance|quarry|bubble|^vehicle$|^choir_(shell|rocket|mortar)/i;

/** Damage class of a weapon key when the hit path did not name one: 'explosive', 'fire' or 'small'. */
export function damageClassOf(weapon) {
  const key = String(weapon ?? '');
  if (FIRE_KEYS.test(key)) return 'fire';
  if (EXPLOSIVE_KEYS.test(key)) return 'explosive';
  return 'small';
}

/**
 * Weapon keys of the player-built defences (structures/kinds). Their damage is credited to the builder, but it is
 * the structure's: hit and kill events carry `sf` (public/js/combat/feedback.js gives no hit or kill confirmation for them).
 */
export const STRUCTURE_WEAPONS = Object.freeze(new Set(['mgturret', 'atturret', 'flameturret', 'mortarpit', 'railgun', 'tesla', 'mines']));

export class UnitBody {
  constructor(system, unit) {
    this.system = system;
    this.unit = unit;
    this.id = unit.id;
    this.unitBody = true;
    this.unitDef = unit.def;
    // Ascended units: hitboxes scale any pose def a behavior swaps in (shared/player-hitboxes.js).
    if (unit.scale > 1) this.unitScale = unit.scale;
    this.team = unit.team;
    this.name = unit.def.name;
    this.vehicleId = null;
    this.npcRole = null;
    this.crouch = false;
    this.proneT = 0;
    this.bodyScale = 1;
    this.armor = 0;
    this.pitch = 0;
    this.input = null;
    this.lives = 1;
    this.shotSeq = 0;
    this.kills = 0;
    this.deaths = 0;
    this.score = 0;
    this.spawnProtectedUntil = 0;
    this.spawnProtected = false;
    this.burn = null;
    this.burning = 0;
    this.molotovBurning = 0;
    this.panic = 0;
    this.concussedUntil = 0;
    this.soakedUntil = 0;
    this.hist = [];
    this.lastDamage = null;
    this.lastDamagedAt = -Infinity;
    this.pendingHit = null;
  }

  get x() { return this.unit.x; }
  set x(value) { this.unit.x = value; }
  get y() { return this.unit.y; }
  set y(value) { this.unit.y = value; }
  get z() { return this.unit.z; }
  set z(value) { this.unit.z = value; }
  // Blast and melee impulses never move a unit: its behavior owns its motion.
  get vx() { return this.unit.vx; }
  set vx(_value) {}
  get vy() { return this.unit.vy; }
  set vy(_value) {}
  get vz() { return this.unit.vz; }
  set vz(_value) {}
  get yaw() { return this.unit.yaw; }
  get eyeY() { return this.unit.y + this.unit.def.height * 0.75; }
  get hp() { return this.unit.hp; }
  set hp(value) { this.unit.hp = value; }
  get state() { return this.unit.alive ? 'alive' : 'dead'; }
  set state(_value) {}
  // What state-gated and dropOnBreak hit zones are resolved against (shared/player-hitboxes.js).
  get unitState() { return this.unit.state; }
  get unitParts() { return this.unit.parts; }
  get unitHpZones() { return this.unit.hpZones; }

  /** Name the zone, impact point and damage class of the hit the next takeDamage() applies. */
  markHit(zone = null, point = null, cls = null) {
    this.pendingHit = { zone, point, cls };
    return this;
  }

  /** PlayerEntity.takeDamage's signature. Returns true when the hit kills the unit. */
  takeDamage(amount, _headshot = false, attacker = null, weapon = '') {
    const mark = this.pendingHit;
    this.pendingHit = null;
    const lethal = this.system.damage(this.unit, { amount, attacker, weapon,
      zone: mark?.zone ?? null, point: mark?.point ?? null, cls: mark?.cls ?? null });
    if (this.lastDamage && STRUCTURE_WEAPONS.has(weapon)) this.lastDamage.structure = true;
    return lethal;
  }

  /** Lag-compensation sample (server/sim/combat.js rewindVictim). */
  record(now) {
    const hist = this.hist;
    const u = this.unit;
    if (hist.length >= HISTORY_SAMPLES) {
      const sample = hist.shift();
      sample.t = now; sample.x = u.x; sample.y = u.y; sample.z = u.z; sample.yaw = u.yaw;
      sample.unitState = u.state; sample.unitParts = u.parts;
      hist.push(sample);
      return;
    }
    hist.push({ t: now, x: u.x, y: u.y, z: u.z, yaw: u.yaw, unitDef: this.unitDef, unitScale: this.unitScale,
      unitState: u.state, unitParts: u.parts, unitHpZones: u.hpZones, vehicleId: null });
  }
}
