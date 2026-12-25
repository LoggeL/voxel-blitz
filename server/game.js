import { BASTION_LAYOUTS, bastionDefenderSolid } from '../shared/world/bastion-layouts.js';
import { FlameSystem, extinguish, igniteFromLava, updateBurn } from './sim/fire.js';
// Authoritative fixed-step simulation facade. Transport, room management and
// map delivery stay outside; focused simulation modules own player state,
// movement, combat and spawn selection.

import {
  AIR,
  MC_LAVA,
  MC_WATER,
  FLUID_BLOCKS,
  isSolidBlock,
  portalAt,
  worldDimensions,
  createMapState,
  getMapMeta,
} from '../shared/worlddata.js';
import { shapeHasMaterial } from '../shared/world/voxel-shapes.js';
import { DEFAULT_MAP_ID, isTitanfall, modeHasVehicles } from '../shared/modes.js';
import { NETWORK_PRESENTATION } from '../shared/networking.js';
import { ARTILLERY_RULES } from '../shared/artillery-rules.js';
import { TICK_MS } from './protocol/admission.js';
import { TickTiming } from './diagnostics.js';
import { startTicker } from './sim/ticker.js';
import { KILLCAM, isTitanHullKillKey, killcamEligible } from '../shared/killcam-rules.js';
import { makeSnapshot } from './protocol/snapshot.js';
import { medkitMovement, medkitCombat, medkitRulesFor } from '../shared/medkit.js';
import { interruptMedkit, updateMedkit } from './sim/medkit.js';
import { evKill, evRespawn, evDie, evHit, stampHitSources } from './protocol/events.js';
import { KillAnnouncer } from './sim/kill-announcer.js';
import { MatchSceneRecorder } from './sim/match-scene.js';
import { ModeController } from './modes.js';
import {
  PlayerEntity,
  clampWeaponSlot,
  wrapAngle,
} from './sim/player.js';
import { stepMovement, updateCondition, updateTimers } from './sim/movement.js';
import { stepOnDeck } from './sim/deck-ride.js';
import { resolveWeaponIntent, stepFlyingRounds } from './sim/combat.js';
import { cancelCharge } from './sim/charge.js';
import { SpawnSelector } from './sim/spawn.js';
import { groundNavigation } from './bot-navigation.js';
import { VehicleSystem } from './sim/vehicles.js';
import { parseVehicleAction } from './protocol/admission.js';
import { ProjectileSystem } from './sim/projectiles.js';
import { createSimulationContexts } from './sim/context.js';
import { StructureSystem } from './sim/structure.js';
import { ChangedBlocks, ChangeStamps } from './sim/changed-blocks.js';
import { CHAOS_CASH_RULES, TRAINING_AMMO_RULES } from '../shared/powerups.js';
import { findChaosCashSites } from '../shared/chaos-cash-sites.js';
import { PowerupSystem } from './sim/powerups.js';
import { findPowerupSites, findTrainingAmmoSites, isPowerupSiteSupported } from '../shared/powerup-sites.js';
import {
  clampGrenadeCharge,
  clampGrenadeCook,
  clampGrenadeType,
  grenadeTypeAt,
} from '../shared/grenade-rules.js';

const MAX_PITCH = (80 * Math.PI) / 180;

// Background work slices (structure template warm-up) run in the gap right
// after a room tick completed, one slice per gap, so no tick waits for one.
const afterTickQueue = [];
let afterTickScheduled = false;
let tickingEngines = 0;
// GameEngine.step's phases, timed every tick (the long-tick log names the slow ones).
export const TICK_PHASES = ['mode', 'bots', 'vehicles', 'movement', 'combat', 'structure', 'rules', 'snapshot'];
/** Time since `since` into phases[index]; returns now (the next phase's start). */
function endPhase(phases, index, since) {
  const now = performance.now();
  phases[index] = now - since;
  return now;
}
/** ' (bots 30.1, vehicles 4.2 ms)': the phases of the last step of at least 0.5 ms, slowest first. */
function phaseSummary(phases) {
  const rows = [];
  for (let i = 0; i < TICK_PHASES.length; i++) if (phases[i] >= 0.5) rows.push([TICK_PHASES[i], phases[i]]);
  rows.sort((a, b) => b[1] - a[1]);
  return rows.length ? `; ${rows.map(([name, ms]) => `${name} ${ms.toFixed(1)}`).join(', ')} ms` : '';
}
/** CPU ms this thread has used (0 before Node 23.9). */
function threadCpuMs() {
  const used = process.threadCpuUsage?.();
  return used ? (used.user + used.system) / 1000 : 0;
}
function runAfterTick() {
  afterTickScheduled = false;
  const fn = afterTickQueue.shift();
  if (!fn) return;
  try { fn(); } catch (error) { console.error('[voxel-blitz] after-tick task failed:', error); }
  // When the last room closes, there is no next tick to wake queued work.
  if (tickingEngines === 0) flushAfterTick();
}
function flushAfterTick() {
  if (afterTickQueue.length && !afterTickScheduled) { afterTickScheduled = true; setImmediate(runAfterTick); }
}
/**
 * Run `fn` once right after the next room tick completes (setImmediate, after
 * every tick due in that event-loop turn), or at once (setImmediate) while no
 * room ticks.
 */
export function afterRoomTick(fn) {
  afterTickQueue.push(fn);
  if (tickingEngines === 0) flushAfterTick();
}
const LAVA_DAMAGE = 12;
const LAVA_DAMAGE_INTERVAL_S = 0.25;
// Seconds a body keeps burning after it leaves lava; water puts it out at once.
const LAVA_BURN_S = 4;
// Head-submerged grace before drowning ticks, then damage per interval.
const DROWN_GRACE_S = 8;
const DROWN_DAMAGE = 6;
const DROWN_INTERVAL_S = 0.5;
const SPAWN_PROTECTION_MS = 1500;
/** A present rate-control axis clamped to [-1, 1] (malformed is neutral), undefined when omitted. */
const rateControl = (msg, field) => Object.hasOwn(msg, field)
  ? Number.isFinite(msg[field]) ? Math.max(-1, Math.min(1, msg[field])) : 0 : undefined;
/** Vehicle actions that move a body between seats or out of a hull. */
const SEAT_TRANSITIONS = new Set(['enter', 'exit', 'seat']);

export class GameEngine {
  constructor(callbacks = {}) {
    this.broadcast = callbacks.broadcast || (() => {});
    const fallbackMapId = typeof callbacks.mapMeta?.id === 'string'
      ? callbacks.mapMeta.id
      : DEFAULT_MAP_ID;
    this.world = callbacks.world || createMapState(fallbackMapId);
    this.mapMeta = callbacks.mapMeta || this.world.meta || getMapMeta(fallbackMapId);
    this.solidAt = (x, y, z) => isSolidBlock(this.world.getBlock(x, y, z));
    // Resolve the current world's reader once per ray, not once per cell.
    // Custom worlds and filtered predicates still use their own solidity test.
    this.solidAt.rayPredicate = () => this.world.getBlock?.solidVoxel;
    // Whole columns of solid levels as bits (SolidColumns, shared/world/state.js), or null for ad-hoc worlds.
    this.solidAt.columns = () => this.world.getBlock?.solidColumns?.() ?? null;
    // Shaped cells travel with the getter (shared/world/voxel-shapes.js). Set on this
    // closure itself: bots capture `solidAt` once. Ad-hoc worlds may lack shapes.
    this.solidAt.shapeAt = (x, y, z) => this.world.shapeAt?.(x, y, z) ?? null;
    this.solidAt.hasShapes = () => this.world.hasShapes === true;
    // Smooth battlefield ground (shared/world/ground-field.js) travels the same way;
    // derive it at room creation, not in the first tick.
    this.solidAt.groundField = () => this.world.groundField?.() ?? null;
    this.solidAt.groundField();
    // A running flood field (world.flood, shared/world/flood-field.js) answers for the cells it covers.
    this.fluidAt = (x, y, z) => {
      const flood = this.world.flood;
      if (flood?.fields.length) { const wet = flood.wetCell(x, y, z); if (wet !== undefined) return wet; }
      return FLUID_BLOCKS.has(this.world.getBlock(x, y, z));
    };
    this.teleportSerial = 0;

    // Bastion defenders collide with the layout's invisible gates; a bare {id} meta falls back to the registry.
    const gateAt = (x,y,z) => bastionDefenderSolid(this.mapMeta?.bastion ?? BASTION_LAYOUTS[this.mapMeta?.id], x, y, z);
    this.defenderSolidAt = (x,y,z) => this.solidAt(x,y,z) || gateAt(x, y, z);
    // A gate cell is solid whole, whatever voxel is behind it.
    this.defenderSolidAt.shapeAt = (x,y,z) => (gateAt(x, y, z) ? null : this.solidAt.shapeAt(x, y, z));
    this.defenderSolidAt.hasShapes = this.solidAt.hasShapes;
    this.defenderSolidAt.groundField = this.solidAt.groundField;

    this.entities = new Map();
    this.npcs = new Map();
    this.combatants = {
      *values() { yield* this.humans.values(); yield* this.npcs.values(); },
      humans: this.entities, npcs: this.npcs,
      get(id) { return this.humans.get(id) || this.npcs.get(id); },
      has(id) { return this.humans.has(id) || this.npcs.has(id); },
    };
    this.objectives = new Map();
    this.changedBlocks = new ChangedBlocks();
    // Monotonic count of block replacements; navigation fields key their rebuild on it.
    this.blockRevision = 0;
    // Bounded [revision, voxel index] log of recent deltas: lets terrain watchers
    // locate a voxel that changed twice (rubble landing in a crater) without a rebuild.
    this.blockJournal = [];
    /** Which patches of columns changed last, and when (see revisionNear); one grid per map size. */
    this.changeStamps = null;
    /** The last revision in the stamps, and the last one that bypassed them (a world restore). */
    this.stampedRevision = this.unlocatedRevision = 0;
    const genericSpawns = Array.isArray(this.mapMeta?.spawns?.fun)
      ? this.mapMeta.spawns.fun
      : [];
    this.spawnPoints = (genericSpawns.length ? genericSpawns : this.world.findSpawns(12))
      .map((spawn) => ({ ...spawn }));

    this.now = Date.now();
    this.intervalMs = TICK_MS;
    this.running = false;
    this.stopTicker = null;
    // Long ticks are logged with the room's mode, map, bodies, the number of rooms
    // ticking and the step's slow phases (tickPhases: ms per TICK_PHASES entry, last step).
    this.tickPhases = new Float64Array(TICK_PHASES.length);
    this.tickTiming = new TickTiming({ budgetMs: () => this.intervalMs,
      describe: () => `${this.mode?.mode}/${this.mapMeta?.id}, ${this.entities.size + this.npcs.size} bodies, ${tickingEngines} rooms`
        + phaseSummary(this.tickPhases) + (this.tickCpuMs > 0 ? `; cpu ${this.tickCpuMs.toFixed(1)} ms` : '') });
    // The phases are wall clock: a long tick with little CPU was a tick the machine gave to others.
    this.tickCpuMs = 0;
    this.blockHp = new Map();
    this.blockMining = new Map();
    // Glass damage inside a shaped cell whose coarse material is something else, keyed like blockHp.
    this.blockGlass = new Map();
    this.blockDamage = new Map();
    this.tickBlockDamage = new Map();
    this.tickBlocks = [];
    this.tickEvents = [];
    this.tickHooks = [];
    this.projectiles = new ProjectileSystem();
    // Sniper rounds in flight (shared/bullet-ballistics.js), stepped once per tick.
    this.flyingRounds = [];
    this.flames = new FlameSystem();
    this.killAnnouncer = new KillAnnouncer();

    this.mode = new ModeController(this, { mode: callbacks.mode, mapMeta: this.mapMeta, variant: callbacks.conquestVariant });
    const trainingAmmo = this.mode.mode === 'training' && this.mapMeta?.id === 'killhouse';
    this.powerups = new PowerupSystem({
      solidAt: this.solidAt,
      findSites: () => trainingAmmo
        ? findTrainingAmmoSites(this.world)
        : findPowerupSites(this.world, this.mapMeta),
      isSupported: (site) => isPowerupSiteSupported(this.world, site),
      rng: callbacks.powerupRng,
      now: this.now,
      ...(trainingAmmo ? { rules: TRAINING_AMMO_RULES, types: ['ammo'], prefix: 'training-ammo' } : {}),
    });
    let cashSites;
    this.cash = new PowerupSystem({
      solidAt: this.solidAt,
      findSites: () => cashSites ??= findChaosCashSites(this.world, this.mapMeta),
      isSupported: (site) => isPowerupSiteSupported(this.world, site),
      rng: callbacks.powerupRng, now: this.now,
      rules: CHAOS_CASH_RULES, types: ['cash'], prefix: 'cash',
    });
    this.vehicles = new VehicleSystem(this);
    this.vehicles?.reset(this.mode.mode === 'conquest' ? this.mode.policy.vehicleSpawns?.() ?? this.mapMeta?.conquest?.vehicleSpawns ?? [] : []);
    this.contexts = createSimulationContexts(this);
    // Structural integrity is on in every mode; `structural: false`, a mode's
    // `rules.structural === false` or VOXEL_STRUCTURAL=0 turn it off.
    this.structure = new StructureSystem(this, {
      enabled: callbacks.structural !== false && this.mode.rules?.structural !== false
        && process.env.VOXEL_STRUCTURAL !== '0',
    });
    // Titanfall on Frontier uses only the central play area. Its team seeds
    // are inside, but expanding them by up to 9 m can cross the edge. Keep
    // initial placement, expansion and terrain recovery in the same bounds.
    const area = this.mode.mode === 'titanfall' ? this.mode.policy.playArea : null;
    if (area?.spawns) this.spawnPoints = Object.values(area.spawns).flat();
    this.spawnSelector = new SpawnSelector({
      entities: this.entities,
      isEnemy: (left, right) => this.mode.isEnemy(left, right),
      solidAt: this.solidAt,
      fluidAt: this.fluidAt,
      portalAt: (x, y, z) => portalAt(this.mapMeta, x, y, z),
      spawnBounds: area?.spawns ? { ...this.mapMeta?.spawnBounds, ...area.bounds } : this.mapMeta?.spawnBounds,
      dimensions: this.world.dimensions,
      now: this.now,
      // Every voxel replacement, so cached spawn candidates follow the terrain.
      revision: () => this.world.mutationCount,
    });
    // The best moment of the match, shown to the room at its end (null in modes without one).
    this.scene = MatchSceneRecorder.for(this);
  }

  start(tickRateMs = TICK_MS) {
    if (this.running) return this;
    // Vehicle modes route hulls; any mode with bots (tick hooks) routes them. Built
    // here, the first tick does not sweep the grid (a pristine map copies a cached one).
    if (modeHasVehicles(this.mode.mode) || this.tickHooks.length) groundNavigation(this.world);
    this.intervalMs = tickRateMs;
    this.running = true;
    tickingEngines++;
    let previous = performance.now();
    this.stopTicker = startTicker(tickRateMs, () => {
      const at = performance.now(), cpuAt = threadCpuMs();
      try { this.step(this.intervalMs); } finally {
        const finished = performance.now();
        this.tickCpuMs = threadCpuMs() - cpuAt;
        this.tickTiming.record(finished, finished - at, at - previous);
        previous = at;
        flushAfterTick();
      }
    });
    return this;
  }

  stop() {
    this.running = false;
    this.projectiles.clear();
    this.flyingRounds.length = 0;
    this.flames.clear();
    this.clearCharges();
    this.powerups.clear();
    this.cash.clear();
    if (this.stopTicker) {
      this.stopTicker();
      this.stopTicker = null;
      tickingEngines--;
      if (tickingEngines === 0) flushAfterTick();
    }
    return this;
  }

  clearCharges() {
    for (const player of this.combatants.values()) {
      if (player.charging || player.chargeT > 0 || (player.fireEdgeQueued && player.def.mode === 'charge')) {
        cancelCharge(player);
        player.fireEdgeQueued = false;
        player.fireAimQueued = null;
        player.triggerPrev = !!player.input?.wantFire;
      }
    }
  }

  discardPendingEventsFor(id) {
    const key = String(id);
    for (let i = this.tickEvents.length - 1; i >= 0; i--) {
      if (String(this.tickEvents[i]?.id ?? '') === key) this.tickEvents.splice(i, 1);
    }
  }

  registerTickHook(fn) {
    this.tickHooks.push(fn);
    return () => {
      const index = this.tickHooks.indexOf(fn);
      if (index >= 0) this.tickHooks.splice(index, 1);
    };
  }

  step(intervalMs = this.intervalMs) {
    // A co-op match whose players all disconnected waits for them (InvasionPolicy.holdSimulation).
    if (this.mode.policy?.holdSimulation?.()) return;
    const dt = intervalMs / 1000;
    const phases = this.tickPhases;
    let phaseAt = performance.now();
    this.now += intervalMs;
    this.spawnSelector.setNow(this.now);

    this.mode.beforeTick(dt);
    phaseAt = endPhase(phases, 0, phaseAt);

    for (let i = 0; i < this.tickHooks.length; i++) {
      try { this.tickHooks[i](dt); } catch { /* a broken hook never kills the sim */ }
    }
    phaseAt = endPhase(phases, 1, phaseAt);

    for (const player of this.combatants.values()) updateTimers(player, dt);
    for (const player of this.combatants.values()) player.firing = false;
    this.vehicles?.step(dt);
    this.mode.policy?.stepUnits?.(dt);
    for (const player of this.combatants.values()) {
      const pose = this.vehicles?.seatedPose(player);
      if (!pose) continue;
      Object.assign(player, pose, { vx: 0, vy: 0, vz: 0 });
      // Personal-weapon seats aim the body with the occupant's own look.
      if (this.vehicles.seatAllowsPersonalWeapons?.(player)) this.aimPersonalWeapon(player, dt);
    }
    phaseAt = endPhase(phases, 2, phaseAt);
    for (const player of this.combatants.values()) {
      if (player.state === 'alive') this.integrate(player, dt);
    }
    for (const player of this.combatants.values()) {
      if (player.state === 'alive') updateCondition(player, dt);
    }
    phaseAt = endPhase(phases, 3, phaseAt);
    const combat = this.contexts.combat;
    for (const player of this.combatants.values()) updateBurn(player, dt, combat);
    const choir = this.mode.policy?.choir;
    if (choir) for (const body of choir.bodies()) if (body.burn) updateBurn(body, dt, combat);
    this.flames.step(dt, combat);
    this.projectiles.step(dt, this.contexts.projectiles);
    stepFlyingRounds(this.flyingRounds, dt, combat);
    for (const player of this.combatants.values()) {
      if (player.state === 'alive' && (!player.vehicleId || this.vehicles?.seatAllowsPersonalWeapons?.(player))) {
        resolveWeaponIntent(player, dt, combat);
      } else if (player.charging) {
        // Server-driven seat changes can bypass the player's transition packet.
        cancelCharge(player);
      }
    }
    for (const player of this.combatants.values()) {
      updateMedkit(player, dt, this.mode.phase === 'live');
    }
    phaseAt = endPhase(phases, 4, phaseAt);
    // This tick's destruction: support passes, due collapses, falling chunks.
    this.structure.step();
    phaseAt = endPhase(phases, 5, phaseAt);
    // Clear ended rounds before a policy can reset directly into live play.
    const roundEnded = this.mode.phase !== 'live';
    if (roundEnded) {
      this.powerups.clear();
      this.cash.clear();
      this.projectiles.fire.clear();
      this.projectiles.smoke.clear();
      this.projectiles.clearMines();
    }
    this.mode.tick();
    if (roundEnded || this.mode.phase !== 'live') this.clearCharges();
    if (this.mode.phase !== 'live') {
      this.projectiles.fire.clear();
      this.projectiles.smoke.clear();
      this.projectiles.clearMines();
    }
    this.processRespawns();
    for (const pickups of [this.powerups, this.cash]) pickups.step({
      now: this.now, mode: this.mode.mode, phase: this.mode.phase, round: this.mode.round,
      entities: this.entities, pushEvent: (event) => this.tickEvents.push(event),
    });
    phaseAt = endPhase(phases, 6, phaseAt);

    let players = Array.from(this.combatants.values());
    // Titanfall minions ride compactly in match.titanfall.npc, not as player rows.
    if (this.npcs.size && this.mode.mode === 'titanfall') players = players.filter(player => !player.tfNpc);
    for (const player of players) Object.assign(player, this.mode.playerSnapshot(player));
    stampHitSources(this.tickEvents, this.combatants);
    const snapshot = makeSnapshot(
      players,
      this.tickBlocks,
      this.tickEvents,
      this.now,
      this.mode.matchSnapshot(),
      Array.from(this.tickBlockDamage.values()),
      [...this.powerups.snapshot(), ...this.cash.snapshot()],
      this.projectiles.fire.snapshot(),
      this.projectiles.smoke.snapshot(),
      this.projectiles.mineSnapshot(this.now),
      this.world.dimensions,
      this.vehicles?.snapshot() ?? [],
    );
    const units = this.mode.policy?.unitSnapshot?.();
    if (units) snapshot.units = units;
    const scene = this.recordScene(snapshot);

    this.tickBlocks.length = 0;
    this.tickBlockDamage.clear();
    this.tickEvents.length = 0;
    this.broadcast(snapshot);
    if (scene) this.broadcast(scene);
    endPhase(phases, 7, phaseAt);
  }

  /** The scene of the match is presentation: a fault in it costs the scene, never the tick. */
  recordScene(snapshot) {
    if (!this.scene) return null;
    try { return this.scene.record(snapshot); } catch (error) {
      console.error('[voxel-blitz] match scene:', error);
      this.scene = null;
      return null;
    }
  }

  selectSafestSpawn(pool, player = null, excludeIndex = -1) {
    this.spawnSelector.setNow(this.now);
    return this.spawnSelector.pick(pool, player, excludeIndex, {
      variety: ['fun', 'tdm', 'gungame'].includes(this.mode.mode),
    });
  }

  nextSpawnFor(player, excludeIndex) {
    return this.selectSafestSpawn(this.spawnPoints, player, excludeIndex);
  }

  addClient(id, name) {
    const pid = String(id);
    const existing = this.entities.get(pid);
    if (!existing) {
      const normalizedName = String(name || '').trim().slice(0, 24)
        || 'Player-' + pid.slice(-4);
      const player = new PlayerEntity(pid, normalizedName, this.nextSpawnFor(null, -1), false, this.world.dimensions, { medkitRules: medkitRulesFor(this.mode.mode) });
      this.entities.set(pid, player);
      this.mode.onPlayerAdd(player);
    }
    return this.spawnInfoFor(this.entities.get(pid));
  }

  addBot(id, name) {
    const pid = String(id);
    let normalizedName = name == null ? null : String(name).slice(0, 24);
    const existing = this.entities.get(pid);
    if (existing) return this.spawnInfoFor(existing);
    if (!normalizedName) normalizedName = 'BOT-' + pid.replace(/[^0-9]/g, '');
    const player = new PlayerEntity(pid, normalizedName, this.nextSpawnFor(null, -1), true, this.world.dimensions, { medkitRules: medkitRulesFor(this.mode.mode) });
    this.entities.set(pid, player);
    this.mode.onPlayerAdd(player);
    return this.spawnInfoFor(player);
  }

  restoreWorld() {
    this.clearCharges();
    const { sx: SX, sz: SZ } = worldDimensions(this.world);
    // Template-backed worlds restore their pristine voxels and shapes in place; others
    // copy the map's pristine state, which is only worth it once something broke.
    const inPlace = !!this.world.templateBlocks && this.world.mapId === this.mapMeta.id;
    const source = inPlace || !this.changedBlocks.size ? null : createMapState(this.mapMeta.id);
    this.structure.beginBulk();
    for (const i of [...this.changedBlocks]) {
      const x = i % SX, z = Math.floor(i / SX) % SZ, y = Math.floor(i / (SX * SZ));
      const value = inPlace ? this.world.templateBlock(x, y, z) : source.getBlock(x, y, z);
      if (inPlace && this.world.restoreCell) this.world.restoreCell(x, y, z);
      else if (this.world.setCell) this.world.setCell(x, y, z, value, source?.shapeAt(x, y, z) ?? null);
      else this.world.setBlock(x, y, z, value);
      this.pushBlockDelta(x, y, z, value);
    }
    this.changedBlocks.clear();
    // Watchers rebuild after a restore, as before the journal existed.
    this.blockJournal.length = 0;
    // Pristine voxels again: template support, nothing creaking or falling.
    this.structure.reset();
    this.vehicles?.reset(this.mode.mode === 'conquest' ? this.mode.policy.vehicleSpawns?.() ?? this.mapMeta?.conquest?.vehicleSpawns ?? [] : []);
    // Damage that never removed a voxel must also reset between runs.
    for (const row of this.blockDamage.values()) {
      this.tickBlockDamage.set(`${row.x},${row.y},${row.z}`, { ...row, progress: 0 });
    }
    this.blockDamage.clear(); this.blockHp.clear(); this.blockMining.clear(); this.blockGlass.clear();
    this.projectiles.clear();
    this.flames.clear();
    this.flyingRounds.length = 0;
  }

  /** Transfer one live bot entity to a human without resetting its sim state. */
  takeoverBot(botId, humanId, name) {
    const priorId = String(botId);
    const pid = String(humanId);
    const player = this.entities.get(priorId);
    if (!player?.bot || !pid || this.entities.has(pid)) return null;
    if (!this.mode.onPlayerTakeover(player, pid)) return null;

    // A seated bot hands its seat over: releasing it would drop the body (and an
    // aircraft's pilot) mid-air or leave it standing inside the hull collider.
    this.vehicles?.renameOccupant(priorId, pid);
    this.entities.delete(priorId);
    this.discardPendingEventsFor(priorId);
    player.id = pid;
    player.name = String(name || '').trim().slice(0, 24) || 'Player-' + pid.slice(-4);
    player.bot = false;
    player.input = null;
    player.triggerPrev = false;
    player.fireEdgeQueued = false;
    player.fireAimQueued = null;
    player.quickMeleeQueued = null;
    player.grenadeHandlingQueued = false;
    player.grenadeEdgeQueued = false;
    player.grenadeChargeQueued = 0;
    player.grenadeTypeQueued = 0;
    player.grenadeCookQueued = 0;
    player.grenadeAimQueued = null;
    player.nextThrowAt = 0;
    cancelCharge(player);
    this.entities.set(pid, player);
    return this.spawnInfoFor(player);
  }

  removeClient(id) {
    const pid = String(id);
    const player = this.entities.get(pid);
    if (player) { cancelCharge(player); this.vehicles?.release(player); this.mode.onPlayerRemove(player); }
    this.projectiles.clearMines(pid);
    if (player) this.projectiles.resetGlaive(player, this.contexts.projectiles);
    this.entities.delete(pid);
  }

  spawnInfoFor(player) {
    return {
      id: player.id,
      name: player.name,
      bot: player.bot,
      spawn: {
        x: +player.x.toFixed(2),
        y: +player.y.toFixed(2),
        z: +player.z.toFixed(2),
      },
      hp: player.hp,
      weapon: player.weapon,
      state: player.state,
      tickRate: Math.round(1000 / this.intervalMs),
    };
  }

  applyInput(id, msg) {
    const player = this.entities.get(String(id));
    if (!player || !msg || typeof msg !== 'object') return;
    // enter/exit/seat move the body; cm and weapon act on the hull in place.
    const action = parseVehicleAction(msg.vehicleAction);
    const acted = !!(action && modeHasVehicles(this.mode.mode) && this.mode.phase === 'live'
      && this.vehicles?.action(player, action));
    const seatTransition = acted && SEAT_TRANSITIONS.has(action.type);
    const mountedPacket = Object.hasOwn(msg,'vehicleControlId') || Object.hasOwn(msg,'vehicleControlSeatId');
    const validMountedContext = typeof msg.vehicleControlId === 'string' && msg.vehicleControlId.length > 0 && msg.vehicleControlId.length <= 64
      && typeof msg.vehicleControlSeatId === 'string' && msg.vehicleControlSeatId.length > 0 && msg.vehicleControlSeatId.length <= 32;
    const staleMountedControls = mountedPacket && (!validMountedContext || msg.vehicleControlId !== player.vehicleId
      || msg.vehicleControlSeatId !== player.vehicleSeatId || !this.vehicles?.seatFor(player));
    // Open passenger seats keep infantry fire, reload, ADS and weapon swaps
    // within the seat's arc; grenades and quick melee stay disabled in any seat.
    const personalWeapons = !!player.vehicleId && !seatTransition && !staleMountedControls
      && !!this.vehicles?.seatAllowsPersonalWeapons?.(player, Number.isFinite(msg.yaw) ? wrapAngle(msg.yaw) : undefined);
    const suppressInfantry = ((!!player.vehicleId || mountedPacket) && !personalWeapons) || seatTransition;
    const seatedPersonal = personalWeapons && !suppressInfantry;
    const previous = player.input;
    const keys = msg.keys || {};
    const input = {
      seq: Number.isFinite(msg.seq) ? msg.seq | 0 : (previous ? previous.seq : 0),
      keys: {
        f: !!keys.f,
        b: !!keys.b,
        l: !!keys.l,
        r: !!keys.r,
        jump: !!keys.jump,
        sprint: !!keys.sprint,
        crouch: !!keys.crouch,
        prone: !!keys.prone,
        leanLeft: !!keys.leanL,
        leanRight: !!keys.leanR,
        interact: !!keys.interact,
      },
      vehicleThrottle: Number.isFinite(msg.vehicleThrottle) ? Math.max(-1, Math.min(1, msg.vehicleThrottle)) : undefined,
      vehicleSteer: Number.isFinite(msg.vehicleSteer) ? Math.max(-1, Math.min(1, msg.vehicleSteer)) : undefined,
      vehicleLift: Number.isFinite(msg.vehicleLift) ? Math.max(-1, Math.min(1, msg.vehicleLift)) : undefined,
      vehicleBrake: Number.isFinite(msg.vehicleBrake) ? Math.max(0, Math.min(1, msg.vehicleBrake)) : undefined,
      vehicleBoost: msg.vehicleBoost === true,
      vehicleRudder: Number.isFinite(msg.vehicleRudder) ? Math.max(-1, Math.min(1, msg.vehicleRudder)) : 0,
      vehicleControlId: validMountedContext ? msg.vehicleControlId : undefined,
      vehicleControlSeatId: validMountedContext ? msg.vehicleControlSeatId : undefined,
      // Present rate controls, including zero, suppress legacy angle aiming.
      // A malformed explicit axis is neutral; omission keeps older clients.
      vehiclePitchControl: rateControl(msg, 'vehiclePitchControl'),
      vehicleRollControl: rateControl(msg, 'vehicleRollControl'),
      vehicleYawControl: rateControl(msg, 'vehicleYawControl'),
      // Mouse flight: a centred helicopter stick holds the pitch the pilot set.
      vehicleAttitudeHold: msg.vehicleAttitudeHold === true,
      wantFire: !!msg.wantFire,
      quickMelee: !!msg.quickMelee,
      wantAds: !!msg.wantAds,
      scopeZoom: Number.isFinite(msg.scopeZoom) ? Math.max(0, Math.min(16, msg.scopeZoom)) : 0,
      reload: !!msg.reload,
      cancelMedkit: !!msg.cancelMedkit,
      reloadId: Number.isSafeInteger(msg.reloadId) && msg.reloadId > 0 ? msg.reloadId : 0,
      throwGrenade: !!msg.throwGrenade,
      grenadeHandling: !!msg.grenadeHandling || !!msg.throwGrenade,
      grenadeCharge: clampGrenadeCharge(msg.grenadeCharge),
      grenadeType: clampGrenadeType(msg.grenadeType),
      grenadeCook: clampGrenadeCook(msg.grenadeCook, grenadeTypeAt(msg.grenadeType)),
      viewAge: Number.isFinite(msg.viewAge)
        ? Math.max(
          NETWORK_PRESENTATION.minViewAgeMs,
          Math.min(NETWORK_PRESENTATION.maxViewAgeMs, msg.viewAge),
        )
        : (previous?.viewAge ?? NETWORK_PRESENTATION.defaultViewAgeMs),
      switchTo: undefined,
    };
    input.yaw = Number.isFinite(msg.yaw)
      ? wrapAngle(msg.yaw)
      : (previous ? previous.yaw : player.yaw);
    input.pitch = Number.isFinite(msg.pitch)
      ? Math.max(-MAX_PITCH, Math.min(MAX_PITCH, msg.pitch))
      : (previous ? previous.pitch : player.pitch);
    // Carry/turn lag changes weapon aim without steering the player's feet.
    // Older clients omit viewYaw and retain their original movement convention.
    input.viewYaw = Number.isFinite(msg.viewYaw) ? wrapAngle(msg.viewYaw) : input.yaw;
    // Titanfall only (§3.6): the jump-press sequence (edge de-duplication) and held titan controls.
    if (isTitanfall(this.mode?.mode)) {
      input.jumpSeq = Number.isFinite(msg.jumpSeq) ? msg.jumpSeq & 255 : (previous?.jumpSeq ?? 0);
      input.titanHold = Number.isFinite(msg.titanHold) ? msg.titanHold & 63 : 0;
      // The seated pilot's crosshair ray [x, y, z, yaw, pitch] (camera eye and look); the titan mount converges on it.
      input.titanSight = Array.isArray(msg.titanSight) && msg.titanSight.length === 5 && msg.titanSight.every(Number.isFinite)
        ? msg.titanSight.slice() : undefined;
    } else if (this.mode?.policy?.choir && Array.isArray(msg.titanSight) && msg.titanSight.length === 5 && msg.titanSight.every(Number.isFinite)) {
      // Invasion: the gunship pilot's crosshair ray (server/sim/vehicles-invasion.js).
      input.titanSight = msg.titanSight.slice();
    }
    const requestedWeapon = msg.switchTo != null ? msg.switchTo : msg.weapon;
    if (Number.isFinite(requestedWeapon)) input.switchTo = clampWeaponSlot(requestedWeapon);
    if (suppressInfantry) {
      input.throwGrenade = input.grenadeHandling = input.quickMelee = input.reload = input.wantAds = false;
      input.switchTo = undefined;
    } else if (seatedPersonal) {
      input.throwGrenade = input.grenadeHandling = input.quickMelee = false;
    }
    if (seatTransition || staleMountedControls) input.wantFire = false;
    if (staleMountedControls) {
      for (const axis of ['vehicleThrottle','vehicleSteer','vehicleLift','vehicleBrake','vehicleRudder','vehiclePitchControl','vehicleRollControl','vehicleYawControl']) input[axis] = 0;
      input.vehicleBoost = false;
    }
    if (seatTransition) {
      // This packet still describes the previous controls. A fresh packet can
      // request combat after the successful seat handoff.
      cancelCharge(player);
      player.ads = false; player.adsT = 0; player.mining = null;
      player.triggerPrev = false; player.reloadPrev = false;
      if (player.minigun) player.minigun.spin = 0;
    }
    if (player.bastionRelease) {
      if (!input.wantFire && !input.throwGrenade && !input.grenadeHandling && !input.quickMelee) player.bastionRelease = false;
      input.wantFire = input.throwGrenade = input.grenadeHandling = input.quickMelee = false;
    }
    if (input.grenadeHandling) {
      input.quickMelee = false;
      player.quickMeleeQueued = null;
      input.wantFire = false;
      input.wantAds = false;
      input.reload = false;
      input.switchTo = undefined;
      player.fireEdgeQueued = false;
      player.fireAimQueued = null;
      // Preserve the interruption if a later input arrives before the next tick.
      player.grenadeHandlingQueued = true;
    }
    if (input.quickMelee && !previous?.quickMelee) {
      const aim = msg.meleeAim;
      player.quickMeleeQueued = Number.isFinite(aim?.yaw) && Number.isFinite(aim?.pitch)
        ? { yaw: wrapAngle(aim.yaw), pitch: Math.max(-MAX_PITCH, Math.min(MAX_PITCH, aim.pitch)) }
        : { yaw: input.yaw, pitch: input.pitch };
    }
    const newKit = Number.isSafeInteger(msg.medkitId) && msg.medkitId > player.medkit.ack;
    if (newKit) player.medkitRequest = Math.max(player.medkitRequest, msg.medkitId);
    const kitConflict = input.cancelMedkit || medkitMovement(input.keys) || medkitCombat(input, player.weapon);
    if (kitConflict && (player.medkit.active || player.medkitRequest)) interruptMedkit(player);

    // Healing resolves after combat. A fresh request or a menu drops the field
    // immediately so the trigger-up cannot launch it first. Mounted inputs may
    // still fire the vehicle's weapon.
    const dropField = suppressInfantry || msg.cancelCharge === true || (newKit && !kitConflict);
    if (dropField && player.def.projectile === 'quarry') {
      if (!suppressInfantry) input.wantFire = false;
      player.fireEdgeQueued = false;
      player.fireAimQueued = null;
      cancelCharge(player);
    } else if (player.charging && previous?.wantFire && !input.wantFire && player.def.projectile === 'quarry') {
      // A later look packet in this tick may already contain the recoil kick.
      player.quarryReleaseAim ??= { yaw: input.yaw, pitch: input.pitch };
    }
    if (input.wantFire && !(previous && previous.wantFire)) {
      player.fireEdgeQueued = true;
      // Later look/recoil packets must not redirect a click waiting for a tick.
      player.fireAimQueued = { yaw: input.yaw, pitch: input.pitch, inputSeq: input.seq };
    }
    if (input.throwGrenade && !(previous && previous.throwGrenade)) {
      player.grenadeEdgeQueued = true;
      player.grenadeChargeQueued = input.grenadeCharge;
      player.grenadeTypeQueued = input.grenadeType;
      player.grenadeCookQueued = input.grenadeCook;
      // Freeze the release independently of gun aim in this and later inputs.
      // Legacy or malformed payloads use the sanitized input direction.
      player.grenadeAimQueued = Number.isFinite(msg.grenadeAim?.yaw) && Number.isFinite(msg.grenadeAim?.pitch)
        ? { yaw: wrapAngle(msg.grenadeAim.yaw), pitch: Math.max(-MAX_PITCH, Math.min(MAX_PITCH, msg.grenadeAim.pitch)) }
        : { yaw: input.yaw, pitch: input.pitch };
    }
    if (suppressInfantry || seatedPersonal) {
      if (suppressInfantry) { player.fireEdgeQueued = false; player.fireAimQueued = null; }
      player.grenadeHandlingQueued = false; player.grenadeEdgeQueued = false; player.quickMeleeQueued = null;
      player.grenadeChargeQueued = 0; player.grenadeTypeQueued = 0; player.grenadeCookQueued = 0; player.grenadeAimQueued = null;
    }
    // Two vehicle packets can land in one simulation tick. Carry a launcher
    // press only to the next mount step and only within this seat and mode.
    if (validMountedContext && !staleMountedControls && !action && player.vehicleSeatId === ARTILLERY_RULES.seat) {
      const queued = previous?.launcherTap === true && previous.vehicleControlId === player.vehicleId;
      input.launcherTap = queued || (input.wantFire && !previous?.wantFire);
      // The timing challenge judges the original press, even if a later
      // release or look packet replaces this input before the next tick.
      if (input.launcherTap) input.launcherTapSeq = queued ? previous.launcherTapSeq : input.seq;
    }
    player.input = input;
  }

  /** A personal-weapon passenger looks and aims with their own input, ADS included. */
  aimPersonalWeapon(player, dt) {
    const input = player.input;
    if (!input) return;
    player.yaw = input.yaw;
    player.pitch = input.pitch;
    player.ads = !!input.wantAds && player.deployT <= 0;
    const adsStep = dt / Math.max(0.001, player.def.adsTime);
    player.adsT = Math.max(0, Math.min(1, player.adsT + (player.ads ? adsStep : -adsStep)));
  }

  /** Conquest intent passthrough: {type:'deploy'|'spot'|'support'|'redeploy', ...} from parseConquestIntent. */
  conquestIntent(id, intent) {
    const player = this.entities.get(String(id));
    if (!player || !intent || typeof intent !== 'object') return false;
    return !!this.mode.conquestIntent?.(player, intent);
  }

  /** Team ping passthrough: {call: null | kind} from parsePing. */
  teamPing(id, intent) {
    const player = this.entities.get(String(id));
    return !!player && this.mode.pings?.request(player, intent) === true;
  }

  /** Titanfall intent passthrough: {type:'loadout'|'call'|'ability'|'eject'|'tac'|'rodeo', value} from parseTitanfallIntent. */
  titanfallIntent(id, intent) {
    const player = this.entities.get(String(id));
    if (!player || !intent || typeof intent !== 'object') return false;
    return !!this.mode.titanfallIntent?.(player, intent);
  }

  /** Mark a hull spotted for `team` until `untilMs` (engine clock). */
  spotVehicle(vehicleId, team, untilMs) {
    return !!this.vehicles?.spot?.(vehicleId, team, untilMs);
  }

  integrate(player, dt) {
    if (player.vehicleId) return;
    if (player.rodeoVehicleId) return;
    const ctx = this.contexts.movement;
    ctx.solidAt = this.mode.mode === 'bastion' && !player.npcRole ? this.defenderSolidAt : this.solidAt;
    ctx.movementLocked = !this.mode.canMove(player);
    // A walking deck (Invasion: the REFECTORY) carries whoever is on it.
    const deck = this.mode.policy?.movingDeck?.() ?? null;
    if (!deck && player.deckRide) player.deckRide = null;
    const result = deck ? stepOnDeck(player, dt, ctx, deck) : stepMovement(player, dt, ctx);
    if (player.state === 'alive') this.applyMapVolumes(player, dt);
    return result;
  }

  /** Authored portals move the body at once; lava sets anyone in it alight, water puts fires out. */
  applyMapVolumes(player, dt) {
    const portal = portalAt(this.mapMeta, player.x, player.y + 0.5, player.z);
    if (portal) {
      Object.assign(player, { x: portal.x, y: portal.y, z: portal.z, yaw: portal.yaw,
        vx: 0, vy: 0, vz: 0, vault: null, slide: null, jumpGroundY: null, coyote: 0, grounded: false });
      player.hist = [];
      player.teleportSeq = ++this.teleportSerial;
      return;
    }
    const feet = this.world.getBlock(Math.floor(player.x), Math.floor(player.y + 0.1), Math.floor(player.z));
    const body = this.world.getBlock(Math.floor(player.x), Math.floor(player.y + 0.9), Math.floor(player.z));
    const inLava = feet === MC_LAVA || body === MC_LAVA;
    // Drowning runs independent of lava: a submerged head ticks even in shallow surfs.
    const hx = Math.floor(player.x), hy = Math.floor(player.y + 1.35), hz = Math.floor(player.z);
    const head = this.world.getBlock(hx, hy, hz);
    // A flood field's water drowns like a voxel's (world.flood answers for the cells it covers).
    const floodHead = this.world.flood?.fields.length ? this.world.flood.wetCell(hx, hy, hz) : undefined;
    if (floodHead ?? head === MC_WATER) {
      player.drownT = (player.drownT || 0) + dt;
      if (player.drownT >= DROWN_GRACE_S) {
        player.drownHold = (player.drownHold || 0) + dt;
        if (player.drownHold >= DROWN_INTERVAL_S) {
          player.drownHold -= DROWN_INTERVAL_S;
          // A flood's owner may take the drowning over (its kill credit goes to whoever set it off).
          if (!(floodHead && this.world.flood.at(hx + 0.5, hz + 0.5)?.hooks?.drown?.(player, DROWN_DAMAGE))) {
            const drowned = player.takeDamage(DROWN_DAMAGE, false, null, 'water');
            this.tickEvents.push(evHit('', player.id, DROWN_DAMAGE, false,
              [player.x, player.y + 1.2, player.z], player.lastDamage));
            if (drowned) this.killPlayer(player, null, 'water', false, null);
          }
        }
      }
    } else player.drownT = 0;
    if (!inLava) {
      player.lavaT = 0;
      if (feet === MC_WATER || body === MC_WATER || floodHead !== undefined && this.world.flood.wetCell(hx, Math.floor(player.y + 0.1), hz)) extinguish(player);
      return;
    }
    igniteFromLava(player, LAVA_BURN_S);
    player.lavaT = (player.lavaT || 0) + dt;
    if (player.lavaT < LAVA_DAMAGE_INTERVAL_S) return;
    player.lavaT -= LAVA_DAMAGE_INTERVAL_S;
    const lethal = player.takeDamage(LAVA_DAMAGE, false, null, 'lava');
    this.tickEvents.push(evHit('', player.id, LAVA_DAMAGE, false,
      [player.x, player.y + 0.22, player.z], player.lastDamage));
    if (lethal) this.killPlayer(player, null, 'lava', false, null);
  }

  forceRespawn(player) {
    if (!player || typeof player !== 'object') return false;
    if (player.state === 'alive') this.killPlayer(player, null, 'world', false);
    if (!this.mode.canRespawn(player)) return false;
    this.respawnPlayer(player, this.mode.chooseSpawn(player, player.lastSpawnIndex));
    this.mode.onPlayerRespawn(player);
    return true;
  }

  pushBlockDelta(x, y, z, value) {
    // Replacements are fresh. A staged edit on an undamaged map needs no keys.
    if (this.blockHp.size || this.blockMining.size || this.blockGlass.size || this.blockDamage.size) {
      const key = `${x},${y},${z}`;
      this.blockHp.delete(key);
      this.blockMining.delete(key);
      this.blockGlass.delete(key);
      this.clearBlockDamageRow(key, x, y, z, value);
    }
    this.recordBlockChange(x, y, z, value);
  }

  /**
   * Publish a cell whose shape changed (world.setShape first). The cell lives on,
   * so its accumulated damage stays; only a visible damage row is cleared. A cell
   * carved to air forgets its damage like any replaced block.
   */
  pushShapeDelta(x, y, z) {
    const value = this.world.getBlock(x, y, z);
    const key = `${x},${y},${z}`;
    if (value === AIR) {
      this.blockHp.delete(key);
      this.blockMining.delete(key);
      this.blockGlass.delete(key);
    }
    this.clearBlockDamageRow(key, x, y, z, value);
    this.recordBlockChange(x, y, z, value);
  }

  clearBlockDamageRow(key, x, y, z, value) {
    if (this.blockDamage.delete(key)) {
      this.tickBlockDamage.set(key, { x, y, z, v: value, progress: 0 });
    }
  }

  /** blockRevision of the last change within `reach` metres of (x, z), rounded up to whole patches, or of the last one nobody located. */
  revisionNear(x, z, reach) {
    if (this.blockRevision !== this.stampedRevision) this.stampedRevision = this.unlocatedRevision = this.blockRevision;
    return Math.max(this.unlocatedRevision, this.changeStamps?.near(x, z, reach) ?? 0);
  }

  /** The wire delta `{ i, v, s? }` and the watchers' journal for one changed cell. */
  recordBlockChange(x, y, z, value) {
    const { sx: SX, sy: SY, sz: SZ } = worldDimensions(this.world);
    // An out-of-map cell would wrap onto a real voxel's flat index.
    if (x < 0 || z < 0 || y < 0 || x >= SX || z >= SZ || y >= SY) return;
    const i = ((y * SZ) + z) * SX + x;
    this.changedBlocks.add(i);
    // `s` is the shape after the change; without it the cell is a full block or air.
    const shape = this.world.shapeAt?.(x, y, z);
    this.tickBlocks.push(shapeHasMaterial(shape, value) ? { i, v: value, s: shape.code } : { i, v: value });
    if (this.blockRevision !== this.stampedRevision) this.unlocatedRevision = this.blockRevision;
    this.stampedRevision = ++this.blockRevision;
    if (this.changeStamps?.key !== SX * 4096 + SZ) this.changeStamps = Object.assign(new ChangeStamps(SX, SZ), { key: SX * 4096 + SZ });
    this.changeStamps.note(x, z, this.blockRevision);
    this.blockJournal.push(this.blockRevision, i);
    if (this.blockJournal.length > 16384) this.blockJournal.splice(0, 8192);
  }

  pushBlockDamage(x, y, z, value, progress) {
    const key = `${x},${y},${z}`;
    const row = { x, y, z, v: value, progress };
    this.blockDamage.set(key, row);
    this.tickBlockDamage.set(key, row);
  }

  killPlayer(victim, killer, weaponKey, headshot, markers = null) {
    if (victim.state !== 'alive') return;
    if (victim.unitBody) { this.killUnit(victim, killer, weaponKey, headshot, markers); return; }
    if (victim.objective) {
      victim.hp = 0;
      victim.state = 'dead';
      return;
    }
    this.vehicles?.release(victim);
    const damage = victim.hp <= 0 && victim.lastDamage?.lethal ? victim.lastDamage : null;
    // TTT deliberately carries no kill-reward metadata across hidden roles.
    // An Invasion unit is no announcer subject and no killcam focus.
    const unitKiller = killer?.unitBody === true;
    const announcer = this.killAnnouncer.kill(victim, unitKiller ? null : killer, this.now,
      this.mode.phase === 'live' && this.mode.mode !== 'ttt' && this.mode.isEnemy(killer, victim));
    victim.hp = 0;
    victim.armor = 0;
    interruptMedkit(victim);
    victim.state = 'dead';
    victim.burn = null;
    victim.burning = 0;
    victim.deaths++;
    victim.firing = false;
    victim.ads = false;
    victim.adsT = 0;
    victim.reloading = false;
    victim.reloadStage = null;
    victim.reloadLoose = 0;
    victim.bloom = 0;
    cancelCharge(victim);
    victim.spawnProtectedUntil = 0;
    victim.vx = 0;
    victim.vy = 0;
    victim.vz = 0;
    victim.chute = 0;
    victim.chuteT = 0;
    const modeContext = { weapon: weaponKey || '', headshot: !!headshot };
    const shotTraits = {
      announcer,
      longRange: !!markers?.longRange,
      noScope: !!markers?.noScope,
      dist: markers?.dist,
      damage,
    };
    if (killer && killer !== victim && killer.id !== victim.id) {
      killer.kills++;
      killer.score += this.mode.killScoreDelta(victim, killer, modeContext);
    }
    // The hull a vehicle or titan kill came from, read before the mode's death bookkeeping.
    const killcamFocus = this.killcamFocus(killer, weaponKey);
    this.mode.onPlayerDeath(victim, killer, modeContext);
    // Human replay time is authoritative; bots, minion and world deaths keep mode pacing.
    const killcam = !unitKiller && killcamEligible({ mode: this.mode.mode, victim, killer, weapon: weaponKey, focus: killcamFocus });
    if (killcam && Number.isFinite(victim.respawnAt)) {
      victim.respawnAt = Math.max(victim.respawnAt, this.now + KILLCAM.respawnMs);
    }
    if (killcam && killcamFocus) shotTraits.killcam = killcamFocus;
    this.tickEvents.push(evDie(victim.id, damage));
    const event = evKill(
      killer ? killer.id : '',
      victim.id,
      weaponKey || '',
      !!headshot,
      shotTraits,
    );
    if (unitKiller) event.ktype = killer.unitDef.id;
    this.tickEvents.push(event);
    victim.spawnProtected = false;
  }

  /** A dead Invasion unit: kill credit and a feed row (`vtype` names it, `vbig` marks a heavy machine), none of a player's death bookkeeping. */
  killUnit(victim, killer, weaponKey, headshot, markers = null) {
    const damage = victim.lastDamage?.lethal ? victim.lastDamage : null;
    if (!this.mode.policy.onUnitKilled?.(victim, killer, weaponKey || '')) return;
    const event = evKill(killer ? killer.id : '', victim.id, weaponKey || '', !!headshot, {
      longRange: !!markers?.longRange, noScope: !!markers?.noScope, dist: markers?.dist, damage,
    });
    event.vtype = victim.unitDef.id;
    if (victim.unitDef.boss || victim.unitDef.armor === 'heavy' || victim.unitDef.armor === 'siege') event.vbig = true;
    this.tickEvents.push(event);
  }

  /**
   * Killcam focus of a kill (event `kv`/`ks`): a seated killer's hull and seat; for a titan
   * kill by a killer outside the hull (an auto-titan's stand-in, a drop or leg crush of an
   * empty titan) the titan that killer owns, without a seat. Null on foot.
   */
  killcamFocus(killer, weaponKey) {
    if (!killer) return null;
    if (killer.vehicleId != null && this.vehicles?.vehicles?.has?.(killer.vehicleId)) {
      return { v: String(killer.vehicleId), s: killer.vehicleSeatId == null ? null : String(killer.vehicleSeatId) };
    }
    if (!killer.standIn && !isTitanHullKillKey(weaponKey)) return null;
    let owned = null;
    for (const hull of this.vehicles?.vehicles?.values?.() ?? []) {
      if (hull?.owner == null || String(hull.owner) !== String(killer.id)) continue;
      if (!owned || (hull.hp > 0 && !(owned.hp > 0))) owned = hull;
    }
    return owned ? { v: String(owned.id), s: null } : null;
  }

  respawnPlayer(player, spawn = null, { emitEvent = true, protect = false } = {}) {
    const entity = player && typeof player === 'object'
      ? player
      : this.entities.get(String(player));
    if (!entity) return false;
    this.vehicles?.release(entity);
    this.killAnnouncer.reset(entity);
    const next = spawn || this.nextSpawnFor(entity, entity.lastSpawnIndex);
    entity.applySpawn(next);
    entity.chute = 0;
    entity.chuteT = 0;
    // A fresh life never inherits discs, pickups or fabrications from the last one.
    this.projectiles.resetGlaive(entity, this.contexts.projectiles);
    entity.spawnProtectedUntil = protect ? this.now + SPAWN_PROTECTION_MS : 0;
    entity.spawnProtected = !!protect;
    if (emitEvent) this.tickEvents.push(evRespawn(entity.id, entity.x, entity.y, entity.z));
    return true;
  }

  processRespawns() {
    for (const player of this.entities.values()) {
      if (player.state === 'dead'
          && this.now >= player.respawnAt
          && this.mode.canTimedRespawn(player)) {
        this.respawnPlayer(
          player,
          this.mode.chooseSpawn(player, player.lastSpawnIndex),
          { protect: true },
        );
        this.mode.onPlayerRespawn(player);
      }
    }
  }
}
