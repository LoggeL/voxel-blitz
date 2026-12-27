// Invasion: the Conquest variant in which every soldier defends five lines
// against waves of the Iron Choir (docs/pve-invasion.md). Deploys, kits,
// squads, roles and vehicles are Conquest's; tickets, flag capture, bounds,
// weather and map events are replaced by the lines and the wave director.
import { INVASION_DEBUG_COMMANDS, parseInvasionAction } from '../../../../shared/invasion/actions.js';
import { DEFENDER_TEAM, CHOIR_TEAM, INVASION_DIFFICULTIES, INVASION_ELITES, INVASION_RULES, INVASION_VARIANT, normalizeInvasionDifficulty, teamScale } from '../../../../shared/invasion/rules.js';
import { ADRENALINE_COOLDOWN_MS, DEFAULT_CALLS, packCalls } from '../../../../shared/invasion/loadout.js';
import { beltVariant } from '../../../../shared/conquest-kits.js';
import { UNIT_IDS } from '../../../../shared/invasion/units/index.js';
import { isUnitId } from '../../../../shared/invasion/wire.js';
import { ConquestPolicy } from '../../conquest.js';
import { createAllies } from './allies.js';
import { createDestruction } from './destruction.js';
import { createDropPods } from './droppods.js';
import { createEmplacements } from './emplacements.js';
import { createExtras } from './extras/index.js';
import { createMasonry } from './masonry.js';
import { createEarthworks } from './earthworks.js';
import { createOutposts } from './outposts.js';
import { createWarDamage } from './wardamage.js';
import { createPickups } from './pickups.js';
import { createBarrage } from './barrage.js';
import { createFieldworks } from './fieldworks.js';
import { createFinale } from './finale.js';
import { createReport } from './report.js';
import { createSetPieces } from './setpieces/index.js';
import { Director } from './director.js';
import { Economy } from './economy.js';
import { resolveLayout } from './layout.js';
import { Lines, RETAKE } from './lines.js';
import { createLessons } from './lessons.js';
import { createStrayFire } from './strayfire.js';
import { StructureSystem } from './structures/index.js';
import { createSupport } from './support/index.js';
import { createTide } from './tide.js';
import { createRoadcrew } from './roadcrew.js';
import { UnitSystem } from './units/system.js';
import { createVehicles } from './vehicles.js';

/** How far from the soldier a structure may be built, repaired or sold. */
const BUILD_REACH = 32;
const WORK_REACH = 20;
/** `shot` effects beyond this many in one tick are dropped (they are cosmetic). */
const MAX_SHOTS_PER_TICK = 160;
/** A held match waits this long at most for a rejoined player's client to load (its first input). */
const REJOIN_HOLD_MS = 60_000;

/** Invasion has no tickets, bleed or clock: the lines decide the match. */
class InvasionLedger {
  constructor() {
    this.bleeds = false;
    this.reset(0);
  }
  reset(nowMs) {
    this.max = 1;
    this.tickets = { alpha: 1, bravo: 1 };
    this.startedAt = nowMs;
    this.endsAt = Infinity;
    this.graph = [];
  }
  charge() { return []; }
  refund() { return false; }
  step() { return { low: [], zero: null }; }
  timeExpired() { return false; }
  timeLimitWinner() { return CHOIR_TEAM; }
  finish() {}
  snapshotBleed() { return null; }
}

/** The whole map is playable: no HQ restriction and no combat-area timer. */
class InvasionBounds {
  reset() {}
  step() {}
  clear() {}
  rename() {}
  violation() { return null; }
  restrictedMs() { return 0; }
}

export class InvasionPolicy extends ConquestPolicy {
  constructor(context, engine = null) {
    super({ ...context, rules: { ...context.rules, weather: false, mapEvents: false, friendlyFire: false,
      respawnMs: INVASION_RULES.respawnMs, deployTimeoutMs: INVASION_RULES.deployTimeoutMs } }, engine);
    // Conquest ribbons (toasts, score, medals) are not part of Invasion; the debrief and career skip them.
    this.ribbons.onAward = () => {};
    this.debugEnabled = context.rules?.invasionDebug === true
      || (typeof process !== 'undefined' && process.env?.INVASION_DEBUG === '1');
    /** Effects queued for this tick's `inv_fx` event. */
    this.fx = [];
    /** A human has played in this room: see holdSimulation. */
    this._hadHumans = false;
    /** Wall clock of the rejoin that a held match waits on; Infinity while nobody is back yet, null without a hold. */
    this._holdSince = null;
    this.holdClock = () => Date.now();
    /** A fixed wave-plan seed (tests); null draws a new one per match. */
    this.matchSeed = Number.isInteger(context.rules?.invasionSeed) ? context.rules.invasionSeed : null;
    this.layout = null;
    this.economy = new Economy();
    this.setDifficulty(context.rules?.invasionDifficulty);
    this.units = new UnitSystem(this);
    // Units march on the Choir's objective, which trails the front for a moment after a line falls.
    this.units.api.objective = () => this.lines.choirObjective();
    this.structures = new StructureSystem(this);
    this.lines = new Lines(this);
    this.waves = new Director(this);
    this.support = createSupport(this);
    this.allies = createAllies(this);
    this.hulls = createVehicles(this);
    this.destruction = createDestruction(this);
    this.wardamage = createWarDamage(this);
    this.outposts = createOutposts(this);
    this.droppods = createDropPods(this);
    this.fieldworks = createFieldworks(this);
    this.strayfire = createStrayFire(this);
    this.barrage = createBarrage(this);
    this.tide = createTide(this);
    this.roadcrew = createRoadcrew(this);
    this.lessons = createLessons(this);
    this.pickups = createPickups(this);
    this.finale = createFinale(this);
    this.report = createReport(this);
    this.setpieces = createSetPieces(this);
    this.emplacements = createEmplacements(this);
    this.units.api.masonry = createMasonry(this);
    this.earthworks = createEarthworks(this);
    /** The terms of the doctrine the team voted for (shared/invasion/extras/encore.js), or null. */
    this.terms = null;
    this.extras = createExtras(this);
    this._resetInvasion();
  }

  get variant() { return INVASION_VARIANT; }
  /** The lobby's difficulty (INVASION_DIFFICULTIES); set before the match starts. */
  setDifficulty(id) {
    this.difficulty = normalizeInvasionDifficulty(id);
    this.difficultyRules = INVASION_DIFFICULTIES[this.difficulty];
    this.economy.incomeScale = this.difficultyRules.income;
  }
  /** Factor on damage dealt by `source` (a unit, its body, or anything else), to the soldier `target` if it is one. */
  enemyDamageScale(source, target = null) {
    if (source?.team !== CHOIR_TEAM || !(source.unitBody || source.body?.unitBody)) return 1;
    return this.difficultyRules.damage * (target ? this.extras?.get('relics')?.guard(target) ?? 1 : 1);
  }
  /** A relic takes both hands (extras/relics): no gun, grenade or melee until it is gone or put down. */
  canFire(player) { return !this.extras?.get('relics')?.carrying(player) && super.canFire(player); }
  /** The unit system, as the engine's damage paths see it (server/sim/context.js). */
  get choir() { return this.units; }

  _createLedger() { return new InvasionLedger(); }
  _createBounds() { return new InvasionBounds(); }
  vehicleSpawns() { return createVehicles(this).spawns(); }

  _resetObjectives() {
    super._resetObjectives();
    if (this.units) this._resetInvasion();
  }

  _resetInvasion() {
    this.layout = resolveLayout(this.mapMeta);
    this.units.reset();
    this.structures.reset();
    this.economy.reset();
    this.support.reset();
    this.allies.reset();
    this.hulls.reset();
    this.destruction.reset();
    this.wardamage.reset();
    this.outposts.reset();
    this.droppods.reset();
    this.fieldworks.reset();
    this.strayfire.reset();
    this.barrage.reset();
    this.tide.reset();
    this.roadcrew.reset();
    this.lessons.reset();
    this.pickups.reset();
    this.setpieces.reset();
    this.emplacements.reset();
    this.units.api.masonry.reset();
    this.earthworks.reset();
    this.finale.reset();
    this.waves.reset();
    this.fx = [];
    /** `line:wave` keys a retake reward was paid for. */
    this._retakePaid = new Set();
    this._frame = 0;
    this._sentEmpty = false;
    this._navKey = null;
    this._navGoal = null;
    this._flagsAt = -Infinity;
    /** Name of a soldier who left while dead -> the respawn time they still owe (gateDeploy). */
    this._respawnOwed = new Map();
    this.lines.reset(this.layout);
    /** { gravity, grip }: factors on how soldiers move (server/sim/context.js), or null. Set by extras, the same on the client. */
    this.bodyRules = null;
    this.extras?.call('reset');
  }

  /** The flags mirror the lines (markers, minimap, deploy screen, vehicle pads). */
  onLinesChanged() {
    if (!this.capture || !this.lines) return;
    for (const line of this.lines.lines) {
      const flag = this.capture.flags.find(f => f.id === line.flag);
      if (!flag) continue;
      const held = line.state !== 'lost';
      flag.owner = held ? DEFENDER_TEAM : CHOIR_TEAM;
      flag.bravo = held ? this._unitsAtDeploy(line.def) : 0;
      flag.state = line.state === 'contested' || flag.bravo > 0 ? 'contested' : 'idle';
      flag.control = held ? 1 - line.capture : -1;
      flag.mover = null;
      if (line.def.deploy?.length) flag.spawns = line.def.deploy;
    }
    this._view = null;
    this._syncPads();
    this._syncNav();
  }

  /** Units standing on or beside a line's deploy points. */
  _unitsAtDeploy(def) {
    if (!this.units?.aliveCount) return 0;
    const r2 = INVASION_RULES.deploy.flagRadius ** 2, points = def.deploy ?? [];
    let n = 0;
    for (const u of this.units.units.values()) {
      if (u.def.overhead) continue;
      for (const p of points) if ((u.x - p.x) ** 2 + (u.z - p.z) ** 2 < r2) { n++; break; }
    }
    return n;
  }

  /** A held flag closes on the deploy screen while units are on its deploy points, and opens again after. */
  _syncDeployFlags(now) {
    if (now - this._flagsAt < INVASION_RULES.deploy.refreshMs || !this.capture) return;
    this._flagsAt = now;
    for (const line of this.lines.lines) {
      if (line.state === 'lost') continue;
      const flag = this.capture.flags.find(f => f.id === line.flag);
      if (!flag) continue;
      const hot = this._unitsAtDeploy(line.def);
      flag.bravo = hot;
      flag.state = line.state === 'contested' || hot > 0 ? 'contested' : 'idle';
      flag.control = 1 - line.capture;
    }
  }

  _syncPads() {
    const vehicles = this.vehicleSystem;
    if (typeof vehicles?.setPadOwner !== 'function') return;
    // A lost line's pads go quiet; they never serve the Choir.
    for (const flag of this.capture.flags) vehicles.setPadOwner(flag.id, flag.owner === DEFENDER_TEAM ? DEFENDER_TEAM : null);
  }

  _syncNav() {
    const goal = this.lines.choirObjective(), key = `${this.lines.front}:${goal.line}`;
    if (key === this._navKey || !this.layout) return;
    this._navKey = key;
    const dimensions = this.engine?.world?.dimensions ?? this.mapMeta?.dimensions ?? { sx: 1024, sz: 320 };
    if (goal.line !== this._navGoal) {
      this._navGoal = goal.line;
      this.units.nav.configure(this.lines.region(dimensions, goal.line), goal);
    }
    // During the fallback hold on the fallen post, pre-build the upcoming front's fields in the background
    // instead of wiping the active fields (and leaving units blind once the fallback ends).
    if (this.lines.front !== goal.line) {
      this.units.nav.prepare(this.lines.region(dimensions, this.lines.front), this.lines.objective());
    }
  }

  /** A front post fell (Lines has announced the line itself already). */
  onLineLost(line, next) {
    this.setpieces.onLineLost(line, next);
    this.extras.call('onLineLost', line, next);
    this.tide.onLineLost();
    this.structures.upkeep.onLineLost();
    if (!next) return;
    this.emplacements.onLineLost(line);
    this.fx.push(['line', next.n, next.state]);
    this.fx.push(['fallback', line.n, next.n, INVASION_RULES.capture.fallbackMs]);
    this.waves.onLineLost(this.now);
    const grant = this.economy.onLineLost(line.n);
    if (grant) this.fx.push(['supply', grant, 'fallback']);
  }

  /** A lost post is ours again. Taking one back while a wave runs pays, once per line and wave. */
  onLineReclaimed(line, { assault = false } = {}) {
    this.emplacements.onLineReclaimed(line);
    this.waves.onReclaim(this.now);
    if (!assault) return;
    const key = `${line.n}:${this.waves.wave}`;
    if (this._retakePaid.has(key)) return;
    this._retakePaid.add(key);
    const paid = this.economy.income(RETAKE.reward);
    if (paid) this.fx.push(['supply', paid, 'retake']);
  }

  humanIds() {
    const out = [];
    for (const [id] of this._players) {
      const entity = this._entities.get(id);
      if (entity && !entity.bot && !entity.npcRole) out.push(id);
    }
    return out;
  }
  humanCount() { return this.humanIds().length; }
  /** Allied soldier bots in the match. */
  allyCount() {
    let n = 0;
    for (const [id] of this._players) {
      const entity = this._entities.get(id);
      if (entity?.bot && !entity.npcRole) n++;
    }
    return n;
  }

  onPlayerRemove(player) {
    const entity = this._entity(player), id = String(entity?.id ?? player ?? '');
    const owes = !!entity && !entity.bot && !entity.npcRole && entity.state === 'dead' && entity.respawnAt > this.now;
    if (!super.onPlayerRemove(player)) return false;
    if (owes) this._respawnOwed.set(entity.name, entity.respawnAt);
    this.waves.ready.delete(id);
    // Units and their ordnance hold targets by reference and ask only for `state`.
    if (entity) entity.state = 'dead';
    return true;
  }

  /** Leaving and rejoining does not skip a running respawn timer. */
  gateDeploy(player) {
    if (!super.gateDeploy(player)) return false;
    const entity = this._entity(player), until = this._respawnOwed.get(entity.name);
    if (until !== undefined) {
      this._respawnOwed.delete(entity.name);
      entity.respawnAt = Math.max(entity.respawnAt, until);
    }
    return true;
  }

  // --- teams ---------------------------------------------------------------

  _entity(value) {
    if (typeof value === 'string' && isUnitId(value)) return this.units?.body(value) ?? null;
    return super._entity(value);
  }

  // Every shot and flame sweep asks these of all living units, which have no player state.
  teamFor(player) { return player?.unitBody ? CHOIR_TEAM : super.teamFor(player); }
  canDamage(attacker, target) {
    if (target?.decoy) return attacker?.unitBody === true;
    return attacker?.unitBody && target?.unitBody ? false : super.canDamage(attacker, target);
  }

  _balancedTeam() { return DEFENDER_TEAM; }
  setLobbyTeam(player, _team) { return super.setLobbyTeam(player, DEFENDER_TEAM); }

  /** Distance to the nearest unit, or Infinity. */
  _unitDistance(x, z) {
    let best = Infinity;
    for (const u of this.units.units.values()) if (!u.def.overhead) best = Math.min(best, (u.x - x) ** 2 + (u.z - z) ** 2);
    return Math.sqrt(best);
  }

  /** The same for a deploy point: a field gun is as close as the edge of what it can shoot. */
  _threatDistance(x, z, radius = INVASION_RULES.deploy.hotRadius) {
    let best = Infinity;
    const reach = this.emplacements.range + 2 - radius;
    for (const u of this.units.units.values()) if (!u.def.overhead) best = Math.min(best, Math.hypot(u.x - x, u.z - z) - (u.type === 'vigil' ? reach : 0));
    return best;
  }

  /**
   * Soldiers deploy at the front line's points (the deploy screen offers the other
   * held lines). Points with units on them are left out; a front whose points are
   * overrun sends them to the next held line west, but only once not even two
   * points have a gap of `pressedRadius` (a pressed front is still the front).
   */
  hqPool(player) {
    const front = this.lines?.frontLine();
    if (!front?.def.deploy?.length) return super.hqPool(player);
    if (!this.units.aliveCount) return front.def.deploy;
    const radius = INVASION_RULES.deploy.hotRadius;
    let last = null;
    for (const line of this.lines.lines) {
      const points = line.def.deploy;
      if (line.n < front.n || line.state === 'lost' || !points?.length) continue;
      last = points;
      const safe = points.filter(p => this._threatDistance(p.x, p.z) > radius);
      if (safe.length >= Math.min(2, points.length)) return safe.length === points.length ? points : safe;
      if (line.n === front.n) {
        const pressed = INVASION_RULES.deploy.pressedRadius;
        const gap = points.filter(p => this._threatDistance(p.x, p.z, pressed) > pressed);
        if (gap.length >= Math.min(2, points.length)) return gap;
      }
    }
    if (!last) return front.def.deploy;
    return last.map(p => ({ p, d: this._threatDistance(p.x, p.z) })).sort((a, b) => b.d - a.d).slice(0, 2).map(row => row.p);
  }

  /** A squadmate or a parked hull with units on top of it is no spawn. */
  deployView() {
    const view = super.deployView();
    if (this.units.aliveCount) {
      const radius = INVASION_RULES.deploy.squadRadius, near = p => this._unitDistance(p.x, p.z) < radius;
      view.players = view.players.map(p => (p.state === 'alive' && !p.vehicleId && near(p) ? { ...p, state: 'engaged' } : p));
      view.vehicles = view.vehicles.filter(v => v.type === 'gunship' || v.type === 'helicopter' || v.type === 'plane' || !near(v));
    }
    return view;
  }

  // --- the match -----------------------------------------------------------

  /** GameEngine.step: once everyone who was playing has disconnected, the match and its clock stand still. */
  holdSimulation() {
    const humans = this.humanIds();
    if (!humans.length) {
      const held = this._hadHumans && this.phase === 'live';
      this._holdSince = held ? Infinity : null;
      return held;
    }
    this._hadHumans = true;
    if (this._holdSince === null) return false;
    // Admitted is not loaded: the match goes on with the first input of a returning client.
    if (this.phase !== 'live' || humans.some(id => this._entities.get(id)?.input)) { this._holdSince = null; return false; }
    const wall = this.holdClock();
    if (this._holdSince === Infinity) { this._holdSince = wall; this._holdTickAt = -Infinity; }
    if (wall - this._holdSince >= REJOIN_HOLD_MS) { this._holdSince = null; return false; }
    // One tick a second meanwhile: the loading client gets snapshots, the match all but stands.
    if (wall - this._holdTickAt < 1000) return true;
    this._holdTickAt = wall;
    return false;
  }

  /** ModeController skips tick() on the result screen; refusals and late effects still go out. */
  beforeTick() {
    if (this.phase === 'post') this._flushFx();
  }

  tick() {
    if (this.phase === 'post') { this._flushFx(); super.tick(); return; }
    const now = this.now;
    const dt = Math.max(0, now - this.lastTickAt);
    this.lastTickAt = now;
    this._view = null;
    this._syncRevived();
    this._holdDeployClock();
    if (this.phase === 'live') this._tickLive(now, dt);
    this._flushFx();
  }

  _tickLive(now, dt) {
    this._syncNav();
    // Humans join after the economy exists: their start supply is paid while the first build phase runs.
    if (this.waves.wave === 0 && this.waves.phase === 'build') this.economy.grantSeats(this.humanCount());
    // The CATHEDRAL fell: no wave end and no defeat until every unit is down (finale.js).
    const finale = this.finale.tick(now);
    if (!finale && this.waves.step(now) === 'cleared') this._onWaveCleared();
    if (this.phase !== 'live') return;
    const locked = this.finale.locked;
    if (!locked) this.lines.step(dt, this.waves.phase);
    if (this.lines.overrun && !locked) {
      if (!this.extras.any('onOverrun', this.waves.wave)) { this.waves.finish('defeat'); this._finishMatch(CHOIR_TEAM); }
      return;
    }
    this._syncDeployFlags(now);
    const seconds = dt / 1000;
    this.structures.tick(seconds);
    this.support.tick(seconds);
    this.allies.tick(seconds);
    this.hulls.tick(seconds);
    this.destruction.tick(seconds);
    this.wardamage.tick(seconds);
    this.outposts.tick(seconds);
    this.droppods.tick(seconds);
    this.fieldworks.tick();
    this.strayfire.tick();
    this.barrage.tick();
    this.tide.tick();
    this.roadcrew.tick();
    this.lessons.tick();
    this.pickups.tick(seconds);
    this.setpieces.tick(seconds);
    this.emplacements.tick();
    this.earthworks.tick(seconds);
    this.extras.call('tick', seconds);
    // A vote may have ended the match (extras/encore).
    if (this.phase !== 'live') return;
    this.upgrades.tick();
    this.roles.tick(now, dt);
    this.flagCaches.tick(now);
    this.squadOrders.sync();
    this.comms.tick(now);
    this.reconGadgets.tick(now);
    this.pouches.tick(now, this._entities.values());
    this.supplyCrates.tick(now);
    this.score.tick(now);
  }

  _onWaveCleared() {
    this.extras.call('onWaveCleared', this.waves.wave, this.waves.lastWaveHeld);
    const paid = this.economy.onWaveCleared(this.waves.wave, {
      scale: teamScale(this.humanCount(), this.allyCount()), held: this.waves.lastWaveHeld });
    this.fx.push(['supply', paid, 'wave']);
    if (this.waves.wave >= INVASION_RULES.waves && !this.extras.any('onVictory', this.waves.wave)) {
      this.waves.finish('victory');
      this._finishMatch(DEFENDER_TEAM);
    }
  }

  _matchEndExtras() {
    return { invasion: { wave: this.waves.wave, waves: INVASION_RULES.waves, result: this.waves.phase } };
  }

  _flushFx() {
    if (!this.fx.length) return;
    let list = this.fx;
    this.fx = [];
    this.allies.onFx(list);
    if (list.length > MAX_SHOTS_PER_TICK) {
      let shots = 0;
      list = list.filter(row => row[0] !== 'shot' || ++shots <= MAX_SHOTS_PER_TICK);
    }
    this._emit('inv_fx', { list });
  }

  onPlayerDeath(victim, killer = null, context = {}) {
    // A deploy screen left to time out re-deploys at the front, not at the rear line chosen in an earlier life.
    const last = victim?.bot || victim?.unitBody ? null : this.deploy.state(String(victim?.id)).lastValid;
    if (last) last.spawn = 'hq';
    if (!victim?.unitBody && victim?.id !== undefined && this.phase === 'live') {
      this.waves.onSoldierLost(this.now);
      this.extras.call('onSoldierDown', victim, killer, context);
    }
    // Score, ribbons and revive bookkeeping know soldiers only.
    return super.onPlayerDeath(victim, killer?.unitBody ? null : killer, context);
  }

  // --- units ---------------------------------------------------------------

  /** GameEngine.step, after the vehicles: unit behavior, ordnance and roadkill. */
  stepUnits(dt) {
    if (this.phase !== 'live') return;
    this.units.step(dt);
  }

  /** The deck soldiers can ride on right now (extras/strider), or null. GameEngine.integrate asks for every player. */
  movingDeck() { return this.phase === 'live' ? this.extras.get('strider')?.deck() ?? null : null; }

  /** `snapshot.units` of this tick, or null on the ticks between unit frames. */
  unitSnapshot() {
    const rules = INVASION_RULES.snapshot;
    if (this.phase !== 'live') {
      // Nothing moves on the result screen: one last frame, then silence.
      if (this._postFrame) return null;
      this._postFrame = true;
      return { t: this.now, rows: this.units.snapshotRows() };
    }
    this._postFrame = false;
    if (++this._frame < (this.units.aliveCount > rules.crowded ? rules.everyTicksCrowded : rules.everyTicks)) return null;
    this._frame = 0;
    const rows = this.units.snapshotRows();
    if (!rows.length && this._sentEmpty) return null;
    this._sentEmpty = !rows.length;
    return { t: this.now, rows };
  }

  /** GameEngine.killPlayer with a unit body as the victim. Returns false when it was already dead. */
  onUnitKilled(body, killer, weapon) {
    if (!this.units.kill(body.unit, { killer, weapon })) return false;
    const soldier = killer && !killer.unitBody && this._state(killer) ? killer : null;
    if (soldier) {
      soldier.kills++;
      this.award(soldier.id, 'kill', Math.min(3, Math.max(0.25, body.unitDef.cost / 8)) * (body.unit.elite ? INVASION_ELITES.xp : 1) * (body.unit.worth ?? 1));
      // The allied bots have their own way back to a grenade (allies/rules.js).
      if (!soldier.bot) this.roles.onMachineDown(soldier, ADRENALINE_COOLDOWN_MS);
    }
    this.economy.onKill(body.unit, this.waves.wave, this.waves.scale, this.tide.pay);
    this.pickups.onUnitKilled(body.unit, soldier);
    return true;
  }

  // --- bots ----------------------------------------------------------------

  /** The spot key marks a machine or a place for the allied squad (allies/orders.js). */
  conquestIntent(player, intent) {
    if (intent?.type !== 'spot' || this.phase !== 'live') return super.conquestIntent(player, intent);
    const entity = this._entity(player);
    return !!entity && !!this._state(entity) && this.allies.onSpot(entity);
  }

  setBotDirector() { return true; }
  /** Target candidates of bots and bot gunners: soldiers and the units near them. */
  botPool() { return this.allies.botPool(); }

  botGoal(player) {
    const p = this._entity(player);
    if (this.phase !== 'live' || p?.state !== 'alive') return { kind: 'spectate', target: null, interact: false };
    return this.allies.goalFor(p);
  }

  // --- loadouts ------------------------------------------------------------

  /** A deploy with a `loadout` (shared/invasion/loadout.js): its kit and gadget are the gear, the belt rides the variant. */
  _deployIntent(entity, intent) {
    const { loadout, ...plain } = intent;
    if (!loadout) return super._deployIntent(entity, plain);
    return super._deployIntent(entity, { ...plain, variant: beltVariant(loadout.primary, loadout.grenade) ?? 0, calls: loadout.calls });
  }

  /** The support calls that player carries in this life. */
  callsOf(id) { return this.deploy.state(id).calls ?? DEFAULT_CALLS; }

  /** `{player id: calls}` of the human soldiers; the deploy screen shows a team what is covered. */
  _belts() { return Object.fromEntries(this.humanIds().map(id => [id, packCalls(this.callsOf(id))])); }

  // --- actions -------------------------------------------------------------

  /** Buy-frame actions (`inv:*`, shared/invasion/actions.js). A parsed action is always handled: refusals go out as fx. */
  buy(player, weapon) {
    const action = parseInvasionAction(weapon);
    if (!action) return super.buy(player, weapon);
    const entity = this._entity(player);
    if (!entity || !this._state(entity)) return false;
    const result = this.invasionAction(entity, action);
    if (!result.ok) this.fx.push(['refused', String(entity.id), action.type, result.reason]);
    return true;
  }

  invasionAction(player, action) {
    if (this.phase !== 'live') return { ok: false, reason: 'phase' };
    if (action.type === 'debug') return this._debug(action, player);
    if (action.type === 'ready') return { ok: this.waves.markReady(player.id), reason: 'phase' };
    if (action.type === 'x') return this.extras.onAction(player, action);
    if (player.state !== 'alive') return { ok: false, reason: 'dead' };
    switch (action.type) {
      case 'build': {
        const reachErr = this._buildReachError(player, action.x, action.z);
        if (reachErr) return { ok: false, reason: reachErr };
        const placed = this.structures.place(action.kind, { x: action.x, y: action.y, z: action.z }, action.facing, player);
        return { ok: placed.ok, reason: placed.reason };
      }
      case 'level': {
        const reachErr = this._buildReachError(player, action.x, action.z);
        if (reachErr) return { ok: false, reason: reachErr };
        return this.earthworks.order(player, action);
      }
      case 'repair': {
        const s = this.structures.get(action.id);
        if (!s) return { ok: false, reason: 'structure' };
        if (!this._inReach(player, s)) return { ok: false, reason: 'reach' };
        // Construction brings the health up by itself; there is nothing to pay for yet.
        if (s.building) return { ok: false, reason: 'building' };
        // Under attack it takes time and somebody who stays with it (structures/upkeep.js).
        const cost = this.structures.repairCost(s);
        // Pricing settles pending voxel loss, which can bring the structure down.
        if (!this.structures.get(s.id)) return { ok: false, reason: 'structure' };
        if (!(cost > 0)) return { ok: false, reason: 'full' };
        if (this.waves.phase === 'assault') {
          if (!(this.economy.supply > 0)) return { ok: false, reason: 'supply' };
          if (!this.structures.upkeep.near(player, s)) return { ok: false, reason: 'reach' };
          this.structures.upkeep.begin(s, player);
          return { ok: true, reason: null };
        }
        if (!this.economy.spend(cost)) return { ok: false, reason: 'supply' };
        this.structures.repair(s.id, s.maxHp, player);
        return { ok: true, reason: null };
      }
      case 'rebuild': return this.structures.upkeep.rebuild();
      case 'mod': {
        const s = this.structures.get(action.id);
        if (!s) return { ok: false, reason: 'structure' };
        if (!this._inReach(player, s)) return { ok: false, reason: 'reach' };
        return this.structures.mount(s, action.slot);
      }
      case 'sell': {
        const s = this.structures.get(action.id);
        if (!s) return { ok: false, reason: 'structure' };
        if (!this._inReach(player, s)) return { ok: false, reason: 'reach' };
        // Selling a supporting wall cleanly sells & refunds any mounted turrets that lose support.
        const deps = this.structures.dependentsLosingSupport(s);
        let refund = this.structures.refundFor(s);
        for (const dep of deps) {
          if (!this.structures.get(dep.id)) continue;
          refund += this.structures.refundFor(dep);
          this.structures.remove(dep.id);
        }
        if (!this.structures.remove(s.id)) return { ok: false, reason: 'structure' };
        this.economy.add(refund);
        if (s.standard) this.fieldworks.onSold(s);
        return { ok: true, reason: null };
      }
      case 'call': return this.support.onAction(player, action);
      default: return this.allies.onAction(player, action) ?? this.hulls.onAction(player, action) ?? { ok: false, reason: 'action' };
    }
  }

  _inBuildZone(x, z) {
    const zone = this.lines.frontLine()?.def.buildZone;
    return !!zone && x >= zone.x0 && x <= zone.x1 && z >= zone.z0 && z <= zone.z1;
  }

  _buildReachError(player, x, z) {
    // Strategic Top-Down Build View covers the whole front build zone between waves;
    // during an assault the soldier builds on foot within BUILD_REACH.
    if (this.waves.phase === 'build') return this._inBuildZone(x, z) ? null : 'zone';
    return Math.hypot(player.x - x, player.z - z) <= BUILD_REACH ? null : 'reach';
  }

  _inReach(player, s) {
    if (this.waves.phase === 'build' && s.line === this.lines.front) return true;
    const b = s.bounds;
    return Math.hypot(Math.max(b.x0 - player.x, 0, player.x - b.x1), Math.max(b.z0 - player.z, 0, player.z - b.z1)) <= WORK_REACH;
  }

  _debug(action, player) {
    if (!this.debugEnabled || !INVASION_DEBUG_COMMANDS.includes(action.command)) return { ok: false, reason: 'debug' };
    const n = Number(action.arg), now = this.now;
    switch (action.command) {
      // tp:<x>_<z> or tp:<x>_<y>_<z>
      case 'tp': {
        const v = String(action.arg ?? '').split('_').map(Number);
        if ((v.length !== 2 && v.length !== 3) || !v.every(Number.isFinite) || player.state !== 'alive') return { ok: false, reason: 'arg' };
        const x = v[0] + 0.5, z = v[v.length - 1] + 0.5;
        const y = v.length === 3 ? v[1] : this.units.api.groundY(x, z);
        Object.assign(player, { x, y, z, vx: 0, vy: 0, vz: 0, vault: null, slide: null, jumpGroundY: null, coyote: 0, grounded: false });
        player.hist = [];
        player.teleportSeq = ++this.engine.teleportSerial;
        return { ok: true, reason: null };
      }
      // god[:0]: the sender takes no damage.
      case 'god': {
        if (!player.invasionGodHook) {
          const prior = player.beforeDamage;
          player.invasionGodHook = (amount, attacker, weapon) => (player.invasionGod ? 0 : prior ? prior(amount, attacker, weapon) : amount);
          player.beforeDamage = player.invasionGodHook;
        }
        player.invasionGod = action.arg !== '0';
        return { ok: true, reason: null };
      }
      // build:<kind>_<x>_<z>_<facing> or build:<kind>_<x>_<y>_<z>_<facing>: a finished, free structure, outside any build zone.
      case 'build': {
        const [kind, ...rest] = String(action.arg ?? '').split('_');
        const nums = rest.map(Number);
        if ((nums.length !== 3 && nums.length !== 4) || !nums.every(Number.isInteger)) return { ok: false, reason: 'arg' };
        const [x, y, z, facing] = nums.length === 4 ? nums : [nums[0], this.units.api.groundY(nums[0] + 0.5, nums[1] + 0.5), nums[1], nums[2]];
        const placed = this.structures.place(kind, { x, y, z }, facing, player, { free: true, instant: true });
        return { ok: placed.ok, reason: placed.reason };
      }
      // rocket:<x>_<z>_<height>_<yaw deg>: the soldier's rocket, started there (yaw 0 flies along +x, 90 along +z).
      case 'rocket': {
        const [x, z, up, deg] = String(action.arg ?? '').split('_').map(Number);
        if (![x, z, up, deg].every(Number.isFinite)) return { ok: false, reason: 'arg' };
        const a = deg * Math.PI / 180;
        this.engine.projectiles.launchRocket(player, this.engine.contexts.projectiles, { x: Math.cos(a), y: 0, z: Math.sin(a) }, { origin: [x + 0.5, this.units.api.groundY(x + 0.5, z + 0.5) + up, z + 0.5] });
        return { ok: true, reason: null };
      }
      // wreck:<percent>: every structure loses that share of its health.
      case 'wreck': {
        for (const s of this.structures.list()) this.structures.damage(s.id, s.maxHp * n / 100, null, { x: s.x + 2, z: s.z });
        return { ok: true, reason: null };
      }
      // stray[:snap|burst|rake|flak]: stray fire at the sender now.
      case 'stray': return { ok: this.strayfire.at(player.id, action.arg || null), reason: 'arg' };
      // barrage[:creep|hunt|guns|box]: one fire mission of the Choir's batteries now.
      case 'barrage': return { ok: !!this.barrage.fire(action.arg || null), reason: 'arg' };
      // spawnat:<unit>_<x>_<z>
      case 'spawnat': {
        const [type, sx, sz] = String(action.arg ?? '').split('_');
        const x = Number(sx) + 0.5, z = Number(sz) + 0.5;
        if (!UNIT_IDS.includes(type) || !Number.isFinite(x) || !Number.isFinite(z)) return { ok: false, reason: 'arg' };
        return { ok: !!this.units.spawn(type, x, this.units.api.groundY(x, z), z, { force: true }), reason: 'spawn' };
      }
      // elite:<unit> in front of the post, or elite:<unit>_<x>_<z>: one ascended unit.
      case 'elite': {
        const [type, sx, sz] = String(action.arg ?? '').split('_');
        if (!UNIT_IDS.includes(type)) return { ok: false, reason: 'arg' };
        const goal = sz === undefined ? this.lines.objective() : null;
        const x = goal ? goal.x + 30 : Number(sx) + 0.5, z = goal ? goal.z : Number(sz) + 0.5;
        if (!Number.isFinite(x) || !Number.isFinite(z)) return { ok: false, reason: 'arg' };
        return { ok: !!this.units.spawn(type, x, this.units.api.groundY(x, z), z, { force: true, elite: true }), reason: 'spawn' };
      }
      // x:<extra>[_<arg>...]: that extra's own debug command (extras/index.js).
      case 'x': return this.extras.debug(action.arg, player);
      case 'wave': return { ok: this.waves.jump(Math.trunc(n), now), reason: 'arg' };
      case 'skip':
        this.extras.module('flagship')?.skip();
        return { ok: this.waves.skip(now), reason: 'phase' };
      case 'spawn': {
        const line = this.lines.frontLine();
        if (!line || !UNIT_IDS.includes(action.arg)) return { ok: false, reason: 'arg' };
        const rects = line.def.spawns ?? [], rect = rects.find(r => r.side === 'center') ?? rects[0] ?? null;
        return { ok: !!this.waves.spawnOne(action.arg, line.def, rect), reason: 'spawn' };
      }
      case 'supply':
        if (!Number.isFinite(n)) return { ok: false, reason: 'arg' };
        this.economy.set(n);
        return { ok: true, reason: null };
      case 'line': {
        const ok = this.lines.setFront(Math.trunc(n));
        return { ok, reason: 'arg' };
      }
      // push: call the next push now (or let the announced one enter at once).
      case 'push': return { ok: this.waves.forcePush(now), reason: 'phase' };
      // lose: the front command post falls now.
      case 'lose': return { ok: this.lines.forceLoss(), reason: 'phase' };
      // pod:<x>_<z>: a drop pod with six acolytes and two scythes on (or beside) that spot.
      case 'pod': {
        const [x, z] = String(action.arg ?? '').split('_').map(Number);
        return { ok: this.droppods.call({ x, z, units: ['acolyte', 'acolyte', 'scythe', 'acolyte', 'acolyte', 'scythe', 'acolyte', 'acolyte'] }), reason: 'spawn' };
      }
      // blow:<side> brings that fabricator of the front line down, blow:<side>_pylons only its shield.
      case 'blow': {
        const [side, part] = String(action.arg ?? '').split('_'), rec = this.outposts.list().find(r => r.alive && r.line === this.lines.front && r.side === side);
        if (!rec) return { ok: false, reason: 'unknown' };
        if (part) for (const u of this.outposts.defence(rec.id)?.pylons ?? []) this.units.kill(u);
        else this.outposts.damage(rec.id, 1e6);
        return { ok: true };
      }
      case 'killall':
        for (const u of this.units.list()) this.units.kill(u);
        return { ok: true, reason: null };
      default: return { ok: false, reason: 'debug' };
    }
  }

  // --- snapshots -----------------------------------------------------------

  _conquestExtras() {
    const waves = this.waves, rows = this.structures.wireRows(this.now), plans = this.structures.upkeep.wire(this.now, !!rows);
    return {
      invasion: {
        wave: waves.wave, waves: INVASION_RULES.waves, phase: waves.phase, difficulty: this.difficulty,
        phaseEndsAt: Number.isFinite(waves.phaseEndsAt) ? Math.round(waves.phaseEndsAt) : null,
        front: this.lines.front, lines: this.lines.snapshot(),
        hostiles: { alive: this.units.mobileCount, queued: waves.waiting }, threat: waves.threat,
        // waveName, character, total, fresh, push (assault) and next (build phase forecast).
        ...waves.snapshot(this.now),
        // The front line's entries that a destroyed fabricator keeps shut: [{ side, through }], through = the last wave.
        closed: this.outposts.closedSnapshot(this.lines.front),
        fallback: this.lines.fallbackSnapshot(), reclaim: this.lines.reclaimSnapshot(waves.phase),
        supply: this.economy.supply, ready: [...waves.ready], readyNeeded: this.humanCount(),
        boss: this.units.bossSnapshot(), bosses: this.units.bossesSnapshot(), calls: this.support.snapshot(), belts: this._belts(),
        // orders: [[player id, 'hold' | 'all' | 'follow', x, y, z, bots]], marks: [[unit n, player id]], only while there are any.
        ...this.allies.snapshot(),
        ...(rows ? { structures: rows } : {}),
        // What "rebuild all" would cost and put back: { cost, patches, rows: [[kind, x, y, z, facing]] }.
        ...(plans ? { rebuild: plans } : {}),
        // State of the extras: x.<id> (extras/index.js).
        ...this.extras.snapshot(),
      },
    };
  }
}
