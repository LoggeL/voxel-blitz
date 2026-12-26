// Iron Choir units of one Invasion match: spawning, stepping, the damage
// pipeline, deaths, ordnance and the snapshot rows.
import { unitCode, unitDef } from '../../../../../shared/invasion/units/index.js';
import { ARMOR_FACTOR, UNIT_FLAG, UNIT_STATE, encodeUnit, unitIdFor } from '../../../../../shared/invasion/wire.js';
import { CHOIR_TEAM, INVASION_RULES } from '../../../../../shared/invasion/rules.js';
import { unitHitFx } from '../../../../../shared/invasion/hit-fx.js';
import { nearestCombatPoint, scaledUnitDef } from '../../../../../shared/player-hitboxes.js';
import { callElite, eliteApi, eliteFor, mouldScale } from './elite/_core.js';
import { mulberry32 } from '../../../../../shared/noise.js';
import { createApi } from './api.js';
import { deathImpact } from './impact.js';
import { behaviorFor } from './behaviors/index.js';
import { damageClassOf, UnitBody } from './body.js';
import { SpatialGrid } from './grid.js';
import { NavSystem } from './nav.js';
import { SquadSystem } from './squads/index.js';
import { Stragglers } from './stragglers.js';

/** Units this far from every soldier think at half rate; in a crowded wave that starts closer. */
const FAR_THINK_RANGE = 90;
const CROWDED_THINK_RANGE = 48;
const SOLDIER_REFRESH_TICKS = 15;
/** A closed weak zone or a shield zone that keeps less of a bullet than this reads as BLOCKED on the hitmarker. */
const BLOCKED_BELOW = 0.3;
/** What a weak point takes more while a toll has it ringing. */
const BARED_BONUS = 1.3;
/** The boss panel turns to another boss once the one it shows has not been hit for this long. */
const BOSS_TURN_MS = 5000;
const round2 = n => Math.round(n * 100) / 100;
const yaw256 = yaw => Math.round((((yaw % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2)) / (Math.PI * 2) * 256) & 255;
/** The def's zone of that name; where one part has several boxes, the one of that pose. */
const zoneIn = (def, id, state) => def.zones.find(z => z.id === id && (!z.states || z.states.includes(state)))
  ?? def.zones.find(z => z.id === id) ?? null;

export class UnitSystem {
  constructor(policy, { seed = 0x1c401 } = {}) {
    this.policy = policy;
    this.engine = policy.engine;
    this.seed = seed;
    this.units = new Map();
    this.grid = new SpatialGrid(8);
    this.nav = new NavSystem({
      solid: Object.assign((x, y, z) => this.engine.solidAt(x, y, z), { columns: () => this.engine.solidAt.columns?.() ?? null }),
      blockAt: (x, y, z) => this.engine.world.getBlock(x, y, z),
      structures: () => policy.structures ?? null,
      size: () => this.engine.world?.dimensions ?? null,
      cover: (cls, goal) => this._walkedFrom(cls, goal),
    });
    // Read the map's columns now, with the room, and not in the first wave.
    this.engine.solidAt?.columns?.();
    this.api = createApi(this);
    this.stragglers = new Stragglers(policy);
    this.squads = new SquadSystem(this);
    this.reset();
  }

  get now() { return this.engine.now; }
  get aliveCount() { return this.units.size; }
  /** Where a flow field of a nav class is asked from: the goal line's ways in, any back entry, and live units of that class. */
  _walkedFrom(cls, goal = null) {
    const points = [];
    const line = (goal?.line ? this.policy.lines?.get?.(goal.line)?.def : null) ?? this.policy.lines?.frontLine?.()?.def;
    const back = this.nav.entry;
    for (const { x, z, w = 0, d = 0 } of line?.spawns ?? []) {
      for (const i of [0, 0.5, 1]) for (const j of [0, 0.5, 1]) points.push({ x: x + w * i, z: z + d * j });
    }
    // Without a way in there is nothing to end at.
    if (!points.length) return null;
    // Cover `back` for heavy/giant (bossEntry), and for every class when a shut fabricator routes all units through backEntry.
    // Minions spawned by bosses far behind the front are also covered via live-unit points and ensureCovers().
    if (back && (this.nav.entryAll || cls === 'giant' || cls === 'heavy')) points.push({ x: back.x + (back.w ?? 0) / 2, z: back.z + (back.d ?? 0) / 2 });
    for (const u of this.units.values()) if (u.alive && u.def.nav === cls && !u.def.static) points.push(u);
    return points;
  }

  /** Units that belong to a wave: emplacements (`def.static`) neither hold a wave open nor fill its caps. */
  get mobileCount() {
    let n = 0;
    for (const u of this.units.values()) if (!u.def.static) n++;
    return n;
  }

  reset() {
    for (const u of this.units.values()) u.alive = false;
    this.units.clear();
    this.grid.clear();
    this.dying = [];
    this.ordnance = [];
    /** What the units take for soldiers and is none (support/calls/decoys.js). */
    this.bait = [];
    this.blastSerial = 0;
    this.next = this.next ?? 1;
    this.tick = 0;
    this.soldiers = [];
    this.rng = mulberry32(this.seed);
    /** Set by extras: a factor on what pulls units down, and who a unit takes notice of: (unit, target, distance) => boolean. */
    this.gravityScale = 1;
    this.notices = null;
    this.errors = 0;
    this.lastError = null;
    this.nav.reset();
    this.stragglers.reset();
    this.squads.reset();
  }

  rand() { return this.rng(); }
  get(id) { return this.units.get(id) ?? null; }
  body(id) { return this.units.get(id)?.body ?? null; }
  *bodies() { for (const u of this.units.values()) if (u.alive) yield u.body; }
  list() { return [...this.units.values()]; }

  countOf(type) {
    let n = 0;
    for (const u of this.units.values()) if (u.type === type) n++;
    return n;
  }

  /**
   * One unit of `type` with its feet at (x, y, z), or null when the type is
   * unknown or a cap is reached. opts: { yaw, hp, data, force, elite } (`force` skips
   * the caps: debug spawns, bosses; `elite: true` spawns it ascended, see elite/README.md).
   */
  spawn(type, x, y, z, opts = {}) {
    const def = unitDef(type);
    if (!def || ![x, y, z].every(Number.isFinite)) return null;
    // Emplacements are capped by their own type only: they must not take a wave's places.
    if (!opts.force && ((!def.static && this.mobileCount >= INVASION_RULES.maxAlive) || this.countOf(def.id) >= def.maxAlive)) return null;
    const n = this.next++;
    const yaw = Number.isFinite(opts.yaw) ? opts.yaw : Math.PI / 2;
    // Body and part health follow the lobby's difficulty; miniboss and boss also the humans present now.
    const elite = eliteFor(this, def, opts), director = INVASION_RULES.director;
    const team = def.boss || def.id === director.miniboss || def.id === director.boss
      ? 1 + director.bossHpPerHuman * Math.max(0, (this.policy.humanCount?.() ?? 1) - 1) : 1;
    // An extra may want this one larger or smaller (extras/index.js onMould); an ascended unit is that on top.
    const mould = this.policy.extras?.first('onMould', def, opts) ?? null;
    const scale = mouldScale((elite?.scale ?? 1) * (mould?.scale ?? 1));
    const hpScale = (this.policy.difficultyRules?.hp ?? 1) * (elite?.hp ?? 1) * (mould?.hp ?? 1) * team, maxHp = Math.max(1, Math.round(def.hp * hpScale));
    const u = {
      id: unitIdFor(n), n, code: unitCode(def.id), type: def.id, def, team: CHOIR_TEAM,
      x, y, z, vx: 0, vy: 0, vz: 0, yaw, aimYaw: yaw, aimPitch: 0,
      hp: Number.isFinite(opts.hp) ? opts.hp : maxHp, maxHp, hpScale, partHp: {}, parts: 0,
      state: UNIT_STATE.IDLE, stateSince: this.now, stateUntil: 0, alive: true, target: null,
      data: { ...(opts.data ?? {}) }, lastHit: null, hpZones: def.zones.filter(zone => zone.hp),
      behavior: behaviorFor(def.id), body: null, motion: null, squad: null, flags: 0,
      elite, scale, power: (elite?.damage ?? 1) * (mould?.damage ?? 1), api: this.api,
      /** Bits an extra adds to the row's flags, on top of the band's (shared/invasion/wire.js UNIT_FLAG). */
      marks: !elite && scale !== 1 ? UNIT_FLAG.sized : 0,
      /** What it pays when it dies, in units of its kind: a third as many giants are worth three each. */
      worth: mould?.worth ?? 1,
      /** Set by an extra: its closed weak zones count as open. */
      exposed: false,
    };
    if (elite || scale !== 1 || u.power !== 1) {
      // Behaviors swap `u.def` for stance defs: whatever they assign stays scaled.
      let current = scaledUnitDef(def, scale, !!elite);
      Object.defineProperty(u, 'def', { enumerable: true, configurable: true,
        get: () => current, set: value => { current = scaledUnitDef(value, scale, !!elite); } });
      u.hpZones = u.def.zones.filter(zone => zone.hp);
      u.api = eliteApi(this.api, u);
    }
    for (const zone of u.hpZones) u.partHp[zone.id] = zone.hp * hpScale;
    u.body = new UnitBody(this, u);
    this.units.set(u.id, u);
    this.grid.insert(u);
    this._call(u, 'spawn', u, u.api);
    if (elite) callElite(this, u, 'spawn', u, u.api);
    this.squads.onSpawn(u);
    this.policy.extras?.call('onUnitSpawn', u, opts);
    return u;
  }

  _call(u, hook, ...args) {
    const fn = u.behavior?.[hook];
    if (typeof fn !== 'function') return undefined;
    // A faulty behavior must not take the room's tick down with it.
    try { return fn.call(u.behavior, ...args); } catch (error) {
      this.errors++;
      this.lastError = error;
      if (this.errors <= 5) console.error(`[invasion] ${u.type}.${hook}:`, error);
      return undefined;
    }
  }

  step(dt) {
    if (!(dt > 0)) return;
    const now = this.now;
    this.tick++;
    this.grid.clear();
    // `hidden`: a unit that poses as scenery (behaviors/mimic.js). Guns, bots and other units take it for that.
    for (const u of this.units.values()) if (!u.hidden) this.grid.insert(u);
    if (this.tick % SOLDIER_REFRESH_TICKS === 1) {
      this.soldiers = [...this.engine.entities.values()].filter(p => p.state === 'alive').map(p => ({ x: p.x, z: p.z }));
    }
    this.nav.step(now, this.engine.blockRevision ?? 0);
    this.squads.step();
    for (const u of this.units.values()) {
      if (!u.alive) continue;
      u.data._dt = (u.data._dt ?? 0) + dt;
      if (u.motion) {
        // Scripted motion (climb, leap, hop, charge, crash) runs every tick, in place of update.
        u.data._dt = 0;
        this._motion(u, u.motion, Math.min(0.1, dt));
        // Not while powered down (finale.js): pending elite volleys and blasts would still go off.
        if (u.elite && u.alive && u.motion?.kind !== 'powerdown') callElite(this, u, 'step', u, u.api, Math.min(0.1, dt));
      } else if ((this.tick + u.n) % 2 === 0 || u.data._far !== true) {
        const step = Math.min(0.1, u.data._dt);
        u.data._dt = 0;
        if (!this.stragglers.drive(u, step) && !this.squads.drive(u, step)) this._call(u, 'update', u, u.api, step);
        if (u.elite && u.alive) callElite(this, u, 'step', u, u.api, step);
      }
      if ((this.tick + u.n) % 30 === 0) u.data._far = this._far(u);
      if (u.alive && (u.y < -8 || !Number.isFinite(u.x) || !Number.isFinite(u.y) || !Number.isFinite(u.z))) this.kill(u, { silent: true });
      if (u.alive) u.body.record(now);
    }
    this.stepOrdnance(dt);
    if (this.dying.length && this.dying[0].until <= now) this.dying = this.dying.filter(d => d.until > now);
  }

  _motion(u, m, dt) {
    let done = false;
    try { done = m.step(u, dt); } catch (error) {
      this.errors++;
      this.lastError = error;
      u.motion = null;
      if (this.errors <= 5) console.error(`[invasion] ${u.type} motion ${m.kind}:`, error);
      return;
    }
    if (!u.alive) return;
    if (done && u.motion === m) {
      u.motion = null;
      u.vx = u.vy = u.vz = 0;
      this.api.setState(u, UNIT_STATE.IDLE);
      if (m.onLand) {
        try { m.onLand(u, u.api); } catch (error) {
          this.errors++;
          this.lastError = error;
          if (this.errors <= 5) console.error(`[invasion] ${u.type}.onLand:`, error);
        }
      }
    } else if (u.motion === m && !m.quiet) this._call(u, 'whileMotion', u, u.api, dt);
  }

  _far(u) {
    const range = this.units.size > INVASION_RULES.snapshot.crowded ? CROWDED_THINK_RANGE : FAR_THINK_RANGE;
    for (const s of this.soldiers) if ((s.x - u.x) ** 2 + (s.z - u.z) ** 2 < range * range) return false;
    return true;
  }

  /**
   * Apply one hit to a unit: zone multiplier, armour, the behavior's onDamage,
   * then part and body health. hit: { amount, attacker, weapon, zone, point:
   * [x,y,z]|null, cls }. Returns true when the unit should die; the caller
   * reports the kill through engine.killPlayer(u.body, ...).
   */
  damage(u, hit) {
    const body = u.body, before = u.hp;
    if (!u.alive || !(hit.amount > 0) || u.motion?.invulnerable) {
      body.lastDamage = { healthBefore: before, healthDamage: 0, lethal: false, overkill: 0, unitDamage: 0 };
      return false;
    }
    // The pose the shot met (UnitBody.markHit); without one, the pose of now.
    const def = hit.def ?? u.def, state = hit.state ?? u.state;
    const cls = hit.cls ?? damageClassOf(hit.weapon);
    const explosive = cls === 'explosive' || cls === 'he' || cls === 'at';
    let zoneId = hit.zone;
    if (!zoneId && explosive && hit.point) zoneId = nearestCombatPoint(hit.point, body)?.zone ?? null;
    let zone = zoneId ? zoneIn(def, zoneId, state) : null;
    let part = -1;
    if (zone) {
      // By id: a stance swap replaces the zone objects, and only one of a part's boxes carries its health.
      part = u.hpZones.findIndex(z => z.id === zone.id);
      // A destroyed part is plain plating: no multiplier, no part health.
      if (part >= 0 && (u.parts >> part) & 1) { zone = null; part = -1; }
    }
    let value = hit.amount, blocked = false;
    // A weak zone outside its `states`, or before its `requires` parts are gone, is closed plating.
    // A toll holds it open (support/knock.js); armour that has to go first stays in its way.
    const bared = u.data._baredUntil > this.now;
    if (zone?.weak && !u.exposed && ((zone.states && !bared && !zone.states.includes(state))
        || (zone.requires && !zone.requires.every(id => this.api.partLost(u, id))))) {
      if (Number.isFinite(zone.closed)) { value *= zone.closed; blocked = zone.closed < BLOCKED_BELOW; }
      zone = null; part = -1;
    }
    if (zone?.weak) value *= bared ? zone.weak * BARED_BONUS : zone.weak;
    else if (zone && Number.isFinite(zone.bullets) && !explosive && cls !== 'fire') { value *= zone.bullets; blocked = zone.bullets < BLOCKED_BELOW; }
    // Roadkill ('collision') is stopped by armour; falling masonry arrives as 'he'.
    const piercing = explosive || cls === 'autocannon' || cls === 'aa' || !!zone?.weak;
    if (!piercing) value *= ARMOR_FACTOR[def.armor] ?? 1;
    const info = { amount: value, state, zone: zone?.id ?? zoneId ?? null, weapon: hit.weapon, key: hit.key ?? hit.weapon, explosive, cls, attacker: hit.attacker ?? null,
      point: hit.point ? { x: hit.point[0], y: hit.point[1], z: hit.point[2] } : null };
    const adjusted = this._call(u, 'onDamage', u, info, u.api);
    if (Number.isFinite(adjusted)) value = Math.max(0, adjusted);
    info.amount = value;
    if (u.elite) {
      const elite = callElite(this, u, 'damaged', u, info, u.api);
      if (Number.isFinite(elite)) value = Math.max(0, elite);
      info.amount = value;
    }
    if (this.policy.extras) info.amount = value = Math.max(0, this.policy.extras.fold('onUnitDamage', value, u, info));
    this.squads.onHurt(u, info, value);
    // Rides the hit event as `uf` (shared/invasion/hit-fx.js; client: invasion/fx/weakpoints.js).
    const unitFx = unitHitFx({ weak: !!zone?.weak, part: part >= 0, bullet: !explosive && cls !== 'fire', blocked, value, amount: hit.amount });
    if (part >= 0 && value > 0) {
      u.partHp[zone.id] = Math.max(0, u.partHp[zone.id] - value);
      if (u.partHp[zone.id] <= 0) {
        u.parts |= 1 << part;
        if (info.attacker && !info.attacker.unitBody) u.data._credit = { attacker: info.attacker, weapon: info.weapon };
        this._call(u, 'onPartDestroyed', u, zone.id, u.api);
        this.policy.extras?.call('onPartDestroyed', u, zone.id, info);
        if (zone.stagger > 0) this.api.stagger(u, zone.stagger);
        if (zone.slow > 0) this.api.speedMul(u, `part:${zone.id}`, zone.slow);
      }
    }
    if (info.attacker && !info.attacker.unitBody) u.data._credit = { attacker: info.attacker, weapon: info.weapon };
    if (value >= u.hp && !u.data._lethalAsked && typeof u.behavior?.onLethal === 'function') {
      // Asked once: a behavior that returns true stages its own death (api.crash).
      u.data._lethalAsked = true;
      if (this._call(u, 'onLethal', u, info, u.api) === true && u.alive) {
        u.hp = 1;
        u.lastHit = info;
        u.hitAt = this.now;
        body.lastDamagedAt = this.now;
        body.lastDamage = { healthBefore: before, healthDamage: before - 1, lethal: false, overkill: 0, unitDamage: value, unitFx };
        return false;
      }
    }
    info.over = Math.max(0, value - before) / Math.max(1, u.maxHp);
    u.hp = Math.max(0, u.hp - value);
    u.lastHit = info;
    u.hitAt = this.now;
    body.lastDamagedAt = this.now;
    const lethal = u.hp <= 0;
    body.lastDamage = { healthBefore: before, healthDamage: Math.min(before, value), lethal, overkill: Math.max(0, value - before), unitDamage: value, unitFx };
    return lethal;
  }

  /** Remove a unit. Emits the `death` effect unless silent. Returns false when it was already dead. */
  kill(u, { silent = false, killer = null, weapon = '' } = {}) {
    if (!u?.alive || this.units.get(u.id) !== u) return false;
    u.alive = false;
    u.motion = null;
    u.hp = 0;
    u.state = UNIT_STATE.DYING;
    u.stateSince = this.now;
    u.stateUntil = this.now + INVASION_RULES.snapshot.dyingMs;
    u.vx = u.vy = u.vz = 0;
    this.units.delete(u.id);
    u.body.burn = null;
    u.body.burning = 0;
    this.squads.onDeath(u, { silent });
    if (!silent) {
      this.dying.push({ u, until: u.stateUntil });
      this.api.fx('death', u.n, u.code, round2(u.x), round2(u.y), round2(u.z), yaw256(u.yaw), ...deathImpact(u));
      this._call(u, 'onDeath', u, u.api, u.lastHit);
      if (u.elite) callElite(this, u, 'death', u, u.api, u.lastHit);
    }
    this.policy.onUnitDead?.(u, { silent, killer, weapon });
    this.policy.extras?.call('onUnitDead', u, { silent, killer, weapon });
    return true;
  }

  /** The projectile context for unit explosions: the engine's, minus the stock explosion event (clients draw `boom`). */
  blastContext() {
    const base = this.engine.contexts.projectiles;
    if (this._blastBase !== base) {
      this._blastBase = base;
      this._blastCtx = Object.create(base);
      this._blastCtx.pushEvent = event => {
        if (event?.kind === 'projectileExplode' && event.type === 'choir') return;
        base.pushEvent(event);
      };
    }
    return this._blastCtx;
  }

  /** `snapshot.units.rows`: living units and the ones still playing their death. */
  snapshotRows() {
    const rows = [];
    for (const u of this.units.values()) { u.flags = this.squads.flags(u) | u.marks | (u.data.mark ?? 0); rows.push(encodeUnit(u)); }
    for (const d of this.dying) if (d.until > this.now) rows.push(encodeUnit(d.u));
    return rows;
  }

  /** Serialize one boss/bar/miniboss unit for the HUD snapshot. */
  _bossEntry(u, withId = false) {
    const snap = {
      ...(withId ? { id: u.n, type: u.type, ...(u.data?.bossTag ? { tag: u.data.bossTag } : {}) } : {}),
      name: u.def.name, hp: Math.ceil(u.hp), maxHp: u.maxHp,
      parts: u.def.bar ? this._barParts(u) : u.hpZones.map((zone, i) => ({ id: zone.id, alive: !((u.parts >> i) & 1), hp: round2(this.api.partHealth(u, zone.id)) })),
    };
    const cores = this._cores(u);
    if (cores.length) snap.cores = cores;
    // What it is doing that has a clock (behaviors/_phases.js): { id, ms, of, share? }.
    const phase = this._call(u, 'phase', u, this.api);
    if (phase) snap.phase = phase;
    return snap;
  }

  /**
   * `match.conquest.invasion.boss`: the strongest living boss or miniboss, or null. Kept for backward compatibility;
   * the multi-boss HUD reads `match.conquest.invasion.bosses` (`bossesSnapshot`) so bars never swap or flicker.
   */
  bossSnapshot() {
    let boss = null, fought = null;
    const hitAt = u => u.hitAt ?? -Infinity;
    for (const u of this.units.values()) {
      if (!u.def.boss && !u.def.bar && u.type !== INVASION_RULES.director.miniboss) continue;
      if (!boss || u.maxHp > boss.maxHp) boss = u;
      if (this.now - hitAt(u) < BOSS_TURN_MS && (!fought || hitAt(u) > hitAt(fought))) fought = u;
    }
    if (!boss) { this._bossShown = null; return null; }
    const shown = this._bossShown;
    if (!shown?.alive || (fought && this.now - hitAt(shown) > BOSS_TURN_MS)) this._bossShown = fought ?? boss;
    return this._bossEntry(this._bossShown, false);
  }

  /**
   * `match.conquest.invasion.bosses`: every living boss, battleship, airship or miniboss in deterministic spawn order
   * (`id` ascending) so simultaneous boss bars stay rock-solid and never jump between slots.
   */
  bossesSnapshot() {
    const active = [];
    for (const u of this.units.values()) {
      if (!u.def.boss && !u.def.bar && u.type !== INVASION_RULES.director.miniboss) continue;
      active.push(u);
    }
    active.sort((a, b) => a.n - b.n);
    return active.map(u => this._bossEntry(u, true));
  }

  /** The chips of a unit with more parts than the panel has room for: one a group (`bar` of its definition). */
  _barParts(u) {
    return u.def.bar.map(([id, zones]) => {
      const hp = zones.reduce((sum, zone) => sum + (this.api.partLost(u, zone) ? 0 : this.api.partHealth(u, zone)), 0) / zones.length;
      return { id, alive: zones.some(zone => !this.api.partLost(u, zone)), hp: round2(hp) };
    });
  }

  /**
   * The weak points of `u` that are not always open, for the boss panel: status 'armored' while `requires`
   * parts (`left` of them) are still on, 'closed' outside its `states`, else 'exposed'.
   */
  _cores(u) {
    const byId = new Map();
    for (const zone of u.def.zones) {
      if (!zone.weak) continue;
      const group = byId.get(zone.id) ?? { zone, gated: true, open: false };
      // A zone id can repeat with a box per state: open when any of them is.
      group.gated &&= !!(zone.requires || zone.states);
      group.open ||= !zone.states || zone.states.includes(u.state) || u.data._baredUntil > this.now;
      byId.set(zone.id, group);
    }
    const out = [];
    for (const [id, { zone, gated, open }] of byId) {
      if (!gated) continue;
      const left = zone.requires ? zone.requires.filter(part => !this.api.partLost(u, part)).length : 0;
      out.push({ id, status: left ? 'armored' : open ? 'exposed' : 'closed', left });
    }
    return out;
  }
}
