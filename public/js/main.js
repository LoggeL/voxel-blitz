// Voxel Blitz browser composition root. Mutable gameplay ownership lives in
// Session, LocalPlayer, WeaponState, AvatarRoster, and CombatFeedback.
//
// Boot order: this module keeps only what the main menu needs on its static
// import graph (HUD, session, accounts, career, input, audio facade and the
// shared rules). three.js, the chunk mesher, the weapon/avatar factories and
// the Blender library arrive through the asset scheduler after the menu is
// interactive; joining a match waits for exactly the tasks in MATCH_ASSETS.
import { AccountKeybindings } from './account-keybindings.js';
import { loadingScreen, formatBytes } from './ui/loading-screen.js';
import { claymoreProfile } from '../../shared/claymore-rules.js';
import { applyReticle, applyLocalPresentation, resetLocalPresentation } from './cosmetics/local-presentation.js';
import { bastionRepairAvailable } from '../../shared/bastion.js';
import { FrameRateController } from './engine/frame-rate.js';
import { AdaptiveResolution, dynamicResolution } from './engine/adaptive-resolution.js';
import { LoadGovernor } from './engine/load-governor.js';
import { WEAPON_IDS, HITSCAN_REACH } from '../../shared/combatmath.js';
import { decodeConquestPlayer } from '../../shared/conquest-contract.js';
import { TITANFALL_PLAYER_FLAGS } from '../../shared/titan-contract.js';
import { VAULT_SECONDS } from '../../shared/player-movement.js';
import { medkitRulesFor } from '../../shared/medkit.js';
import { deserializeWorld, worldBlocks, getBlock, getMapDimensions, setBlock, setCell, shapeAt, shapesIn } from '../../shared/world/client-state.js';
import { isMapFrame, parseMapFrame } from '../../shared/world/serialize.js';
import { mapCache } from './engine/map-cache.js';
import { isBattlefieldMap } from '../../shared/world/battlefields.js';
import { normalizeModeId, mapForMode } from '../../shared/modes.js';
import { MAX_BOTS, modeAllowsBots } from '../../shared/lobby-limits.js';
import { Input } from './engine/input.js';
import { HUD } from './ui/hud.js';
import { bastionEventBanner } from './ui/bastion-hud.js';
import { displaySettings } from './ui/display-settings.js';
import { matchRecorder } from './diagnostics/match-recorder.js';
import { DEPLOYABLE_ART, MAP_LABELS, weaponImagePath } from './ui/hud-support.js';
import { mapAtmosphere } from './engine/map-atmosphere.js';
import { GrenadePouchSessionController, WeaponWheelController } from './session/weapon-wheel-controller.js';
import { RunHud } from './ui/run-hud.js';
import { viewport } from './ui/viewport.js';
import { sfx } from './audio/sfx.js';
import { musicVolume } from './audio/music-volume.js';
import { footstepSurfaceAt } from './audio/footsteps.js';
import { Session } from './session/session.js';
import { aimAssistStrength } from './player/aim-assist.js';
import { smokeBlocksSight, copySmokeFields } from '../../shared/smoke-rules.js';
import { mergeTicks } from '../../shared/networking.js';
import { fwdFromAngles } from './util/look.js';
import { nowMs } from './util/math.js';
import { GRENADE_TYPES, GRENADE_TYPE_IDS, grenadeEffectRadius, grenadeThrowFuseMs } from '../../shared/grenade-rules.js';
import { beaconRestricted } from '../../shared/recon-gadgets.js';
import { chaosLevel } from '../../shared/chaos.js';
import { AssetScheduler } from './boot/asset-scheduler.js';
import { assetUrl, loadCssChunk } from './boot/asset-url.js';
import { getBootstrap } from './boot/bootstrap.js';

window.__vbBoot?.phases && (window.__vbBoot.phases.modules ??= Math.round(performance.now() - window.__vbBoot.startedAt));

/** Match runtime namespace (see boot/match-runtime.js) once its task has loaded. */
let runtime = null;
/** Free identifier for Game.handleTick; assigned with the runtime, injected by Node tests. */
let applySnapshotBlocks = null;
/** Lazy map metadata loader (shared/worlddata.js stays off the critical boot graph). */
let _getMapMeta = null;
async function ensureMapMetaLoader() {
  if (!_getMapMeta) _getMapMeta = (await import('../../shared/worlddata.js')).getMapMeta;
  return _getMapMeta;
}
function getMapMeta(id) {
  return _getMapMeta ? _getMapMeta(id) : null;
}
// The menu's play gate needs the HUD before the Game instance exists; a
// `let` declared below `new Game()` would sit in its temporal dead zone.
let hudRef = null;
/** Asset tasks a live match waits for, loaded concurrently. */
const MATCH_ASSETS = Object.freeze(['models', 'runtime', 'audio']);
const menuBoot = typeof window !== 'undefined' ? window.__vbMenuBoot || null : null;
const assets = menuBoot?.assets || new AssetScheduler({ onChange: () => renderAssetStatus() });
/** Join timeline for tools/conquest-join-profile.mjs: User Timing marks `vb:join:<stage>`. */
const joinMark = (stage) => { try { performance.mark(`vb:join:${stage}`); } catch { /* no User Timing */ } };

class Game {
  constructor() {
    const canvas = document.getElementById('game');
    this.input = new Input(canvas);
    this.hud = new HUD();
    hudRef = this.hud;
    // The WebGL renderer, camera, clock, post-process chain and local player
    // belong to the match runtime and are created by ensureRuntime().
    this.rt = null;
    /** Reticle last applied from the authoritative self row; null outside a match. */
    this._liveReticle = null;
    this._menuReturn = false;
    this.renderer = null;
    this.post = null;
    this.camera = null;
    this.clock = null;
    this.player = null;
    this.frameRate = new FrameRateController();
    this.resolution = new AdaptiveResolution();
    /** Sets load.level from the measured frame; `snapshot` is what diagnostics report. */
    this.loadGovernor = new LoadGovernor();
    this.gpuTimer = null;
    this._renderScale = 1;
    this._lastRenderAt = 0;
    this._cpuSeconds = 0;
    this._onFrameVisibility = () => {
      this.frameRate.reset(undefined, document.hidden);
      if (document.hidden) { sfx.stopCosmetics(); sfx.stopAnnouncer(); }
    };
    document.addEventListener('visibilitychange', this._onFrameVisibility);
    this._onPageHide = () => this.recordPerformance();
    window.addEventListener('pagehide', this._onPageHide);
    this.worldview = null;
    this.effects = null;
    this.rig = null;
    this._grenadeCharging = false;
    this._grenadeCook01 = 0;
    this._grenadeCookLeftMs = 0;
    // Pouch/ready feedback for the HUD: denied/advanced are change counters, the rest
    // performance.now() stamps; the fuse tick schedule is measured from the pin pull.
    this._grenadeFeedback = { denied: 0, advanced: 0, readiedAt: null, pinBackAt: null, pinBackReason: null };
    this._grenadeNextTickMs = 0;
    this.weapon = null;
    this.roster = null;
    this.build = null;
    this.feedback = null;
    this.runHud = null;
    this.spectator = null;
    this.ownBody = null;
    this.mapMeta = null;
    this.running = false;
    this.playersCache = Object.freeze([]);
    this.matchState = null;
    this.selfRow = null;
    this.serverNow = null;
    this._lastConsumedSnapSeq = null;
    this._pendingAuthoritativeSnapshots = [];
    /** Live snapshots since the last frame: it takes them as one (receiveTick). */
    this._receivedTicks = [];
    this._bootBlockDeltas = null;
    this._postFrame = { time: 0, panic: 0, pain: 0, scopeActive: false };
    this._padScoreboard = false;
    this._deviceKey = '';
    this._touchContext = {};
    this._inputVehicleSeatKey = '';
    this._loopGeneration = 0;
    this._rafId = 0;
    this._disposed = false;
    this.weaponWheel = new WeaponWheelController({
      input: this.input,
      hud: this.hud,
      forceOpen: debugUi === 'wheel',
      getContext: () => ({
        weapon: this.weapon, self: this.selfRow, match: this.matchState,
        enabled: this.session?.gameplayInputEnabled, alive: !!this.player?.alive,
        spectating: this.spectator?.active === true,
        piloting: this.fpvPilot?.active === true,
        vehicleSeated: this.vehicleController?.active === true,
        personalWeapons: this.vehicleController?.seat?.personalWeapons === true,
        // The Support's MORTAR takes the kit wheel's gadget segment.
        deployable: this.conquestDeployable(),
      }),
      onDeployable: () => this.requestDeployable(),
    });
    this.grenadePouch = new GrenadePouchSessionController({
      input: this.input,
      hud: this.hud,
      getContext: () => ({
        self: this.selfRow, enabled: this.session?.gameplayInputEnabled, alive: !!this.player?.alive,
        spectating: this.spectator?.active === true,
      }),
    });

    const game = this;
    this._gameplay = Object.freeze({
      get running() { return game.running; },
      get alive() { return !!game.player?.alive; },
      // The Conquest deploy screen owns the mouse while it is open.
      get spectating() { return game.spectator?.active === true && !game.killcam?.active && !game.conquestHud?.deploy?.open; },
      get matchState() { return game.matchState; },
      get selfRow() { return game.selfRow; },
    });
    this._acousticRevision = 0;
    // ?pieces=0 (plain mesh, for A/B and smoke runs) | planes | full | 1 overrides the tier's mesh piece detail.
    this._piecesParam = new URLSearchParams(location.search).get('pieces');
    this._acousticsAppliedRevision = 0;
    // Block or shape changed (shapes are interned, so equal codes mean the same cell).
    const edit = (x, y, z, write) => {
      const block = getBlock(x, y, z), shape = shapeAt(x, y, z);
      const result = write();
      const next = getBlock(x, y, z), nextShape = shapeAt(x, y, z);
      if (block !== next || shape?.code !== nextShape?.code) {
        game._acousticRevision++;
        game.vehicleFx?.terrainChanged(x, y, z);
        game.worldview?.chunkStore?.recordBreak?.(x, y, z, block, shape, next, nextShape);
        if (shape || nextShape) game.effects?.impacts?.breaks?.cellChanged(x, y, z, block, shape, next, nextShape);
      }
      return result;
    };
    this._world = Object.freeze({
      get meta() { return game.mapMeta; },
      get dimensions() { return getMapDimensions(game.mapMeta?.id); },
      get mutationCount() { return game._acousticRevision; },
      getBlock,
      shapeAt,
      // The shaped cells of a 16 x 16 column: the mesh pieces' builder reads this world, not the bare getter.
      shapesIn,
      get hasShapes() { return getBlock.hasShapes?.() ?? false; },
      groundField: () => getBlock.groundField?.() ?? null,
      setBlock: (x, y, z, value) => edit(x, y, z, () => setBlock(x, y, z, value)),
      setCell: (x, y, z, value, shape) => edit(x, y, z, () => setCell(x, y, z, value, shape)),
      applyDeltas: (deltas) => {
        this.worldview?.applyDeltas(deltas);
        // Damage chips retain collision until the voxel is actually replaced.
        // Invalidate once per changed batch, including live terrain during replay.
        if (this._acousticsAppliedRevision !== this._acousticRevision) {
          this._acousticsAppliedRevision = this._acousticRevision;
          sfx.invalidateAcoustics();
        }
      },
    });
    this.session = new Session({
      loading: loadingScreen,
      hud: this.hud,
      input: this.input,
      audio: sfx,
      gameplay: this._gameplay,
      callbacks: {
        onEnterLive: (payload) => this.bootLive(payload),
        onDisconnect: () => this.disposeLiveResources(),
        onGameplayEvent: (event) => {
          // Invasion sees every event; its batched unit effects are for it alone and wait while it loads.
          if (this.invasion) this.invasion.handleEvent(event);
          else if (event.kind === 'inv_fx') this._invasionLoad?.held?.push(event);
          if (event.kind === 'inv_fx') return;
          // Conquest HUD (ticker, banners, kill feed, hitmarkers) and objective audio see every event first.
          this.conquestHud?.handleEvent(event, this.myId);
          this.conquestTips?.handleEvent(event);
          this.titanfall?.onEvent(event);
          this.objectiveCues?.handleEvent(event, this.selfRow?.team, this.myId);
          this.conquestSoundscape?.handleEvent(event);
          if (!this.killcam?.active) this.sndAudio?.handleEvent(event, this.myId);
          this.bridgeFx?.handleEvent(event);
          this.mapEventFx?.handleEvent(event);
          // Conquest weather: lightning flash, bolt and (through the soundscape) delayed thunder.
          if (event.kind === 'weather_strike') { this.weatherView?.strike(event, this.camera?.position ?? null); return; }
          if (event.kind === 'vehicle_destroyed' || (event.kind === 'explosion' && event.type === 'vehicle')) {
            this.vehicleDestructionFX?.handleEvent(event);
            return;
          }
          if (event.kind === 'bastion_clear') { this.effects?.clearCombatHazards(); return; }
          if (event.kind === 'bastion_build_refused') {
            // The ghost cannot see structural support: the server's refusal reaches its builder.
            if (String(event.id) === String(this.myId)) this.showBuildRefusal(event.reason);
            return;
          }
          if (event.kind === 'trap') {
            // Innocents hear the effect only; the button and its user stay private.
            if (event.effect !== 'explosion') sfx.bastionCue('bastion_alarm', [event.x, event.y, event.z]);
            this.tttControls?.trapTriggered?.(event);
            return;
          }
          if (event.kind.startsWith('bastion_')) {
            // Transient HUD banners for the tells that need a read before the audio cue.
            const banner = bastionEventBanner(event);
            if (banner) this.hud.bastionBanner(banner);
            if (event.kind !== 'bastion_pickup' || String(event.id) === String(this.myId)) {
              sfx.bastionCue(event.kind, event.pos ?? (Number.isFinite(event.x) ? [event.x, event.y, event.z] : null), event);
            }
            if (event.kind === 'bastion_lane') this.worldview?.bastion?.event?.(event.kind);
            return;
          }
          if (this.killcam?.active && ['shoot', 'bullet', 'quarryGrab', 'hit', 'projectileLaunch', 'projectileUpdate', 'projectileStick',
            'projectileExplode', 'blockDamage', 'block', 'mine'].includes(event.kind)) {
            // Keep the hidden live missiles current for the return from replay.
            // The replay's own audio and effects follow its recorded clock.
            if (event.kind === 'projectileUpdate') this.vehicleFx?.correctMissile(event);
            else if (event.kind === 'projectileExplode') this.vehicleFx?.endMissile(event.pid);
            return;
          }
          if (event.kind === 'projectileUpdate') this.vehicleFx?.correctMissile(event);
          else this.vehicleFx?.handleEvent(event, this.myId);
          if (event.kind === 'kill' && event.killer === this.myId && event.victim !== this.myId && !event.sf) this.bumpStattrak(event);
          // Own RIPTIDE stock (embedded discs, fabrication queue) feeds the fabricate gauge.
          if (event.kind === 'glaiveStock' && event.id === this.myId) this.weapon?.adoptGlaiveStock(event);
          // Only the authoritative catch of an own RIPTIDE disc plays the horn clamp.
          if (event.kind === 'projectileExplode' && event.type === 'glaive' && event.caught === true &&
            event.id === this.myId) this.rig?.glaiveCatch();
          // Remote RIPTIDE mounts clamp or restore on the same authoritative events.
          if ((event.kind === 'glaiveStock' || (event.kind === 'projectileExplode' && event.type === 'glaive'))
            && event.id !== this.myId) this.roster?.glaive(event.id, event);
          this.feedback?.handleEvent(event);
        },
        onRunEvent: (event) => this.runHud?.handleEvent(event),
        onTick: (snapshot, phase) => this.receiveTick(snapshot, phase),
        onScene: (scene) => this.matchScene?.receive(scene),
        onGameplayInputDisabled: () => {
          this.player?.setGameplayInputEnabled(false);
          this.weapon?.clearIntents();
          this.build?.exit();
        },
        onGameplayInputEnabled: () => this.player?.setGameplayInputEnabled(true),
        onMenuBuilt: () => {
          hudRef?.menu?.setPlayReady?.(true);
          if (this._menuReturn) returnToMenuPresentation();
          this._menuReturn = false;
          menuBoot?.remountMenuControls?.();
          renderAssetStatus();
        },
        onResize: () => this.resize(),
        onTeardown: () => this.disposeTerminalResources(),
        // In-game menu RESPAWN: Conquest redeploy while alive in a live match.
        respawn: {
          available: () => this.redeployAvailable(),
          run: () => this.requestRedeploy(),
        },
      },
    });
  }

  get net() { return this.session.net; }
  get myId() { return this.session.myId; }

  /** RESPAWN in the in-game menu: Conquest only, alive, live phase (the server decides). */
  redeployAvailable() {
    return this.matchState?.mode === 'conquest' && this.matchState.phase === 'live'
      && !!this.player?.alive && this.selfRow?.state === 'alive';
  }

  /**
   * Conquest digit 3 with a deployable gadget (the Support MORTAR, the
   * Engineer's FPV drone): the key asks the server to place or launch it (the
   * `mortar` / `fpv` intent) instead of drawing a weapon. The server refuses
   * with a `mortar` / `fpv` event when the kit or the ground says no.
   */
  conquestGadgetDigit(intents) {
    if (intents?.slot !== 2 || !this.conquestDeployable()) return intents;
    this.requestDeployable();
    return { ...intents, slot: null };
  }

  /**
   * The deployable gadget the own kit carries while alive on foot in Conquest
   * ('mortar', 'fpv'), else null. Flying the drone it is 'fpv' (the key cuts the link).
   */
  conquestDeployable() {
    if (this.matchState?.mode !== 'conquest' || this.vehicleController?.vehicle || this.selfRow?.state !== 'alive') return null;
    if (this.fpvPilot?.active) return 'fpv';
    return this.conquestHud?.deployableFor?.(this.selfRow) ?? null;
  }

  /**
   * Place the Support mortar or launch / cut the Engineer's FPV drone: slot key
   * 3, the kit wheel's gadget segment (mouse, pad Y hold, touch) and the touch
   * MORTAR / FPV button all send this one intent.
   */
  requestDeployable() {
    const id = this.conquestDeployable();
    if (id === 'mortar') return !!this.net?.sendConquest({ mortar: 1 });
    if (id === 'fpv') return !!this.net?.sendConquest({ fpv: 1 });
    // The Support's AMMO CRATE and the Medic's MEDICAL CRATE: place (move) it ahead.
    if (id === 'ammocrate' || id === 'medcrate') return !!this.net?.sendConquest({ crate: 1 });
    return false;
  }

  /**
   * Send the redeploy intent. The server kills the player and the deploy
   * screen opens on that death (it frees the mouse). A refusal (cooldown)
   * leaves the player alive with the menu closed and the pointer free, so the
   * menu comes back instead of leaving them stranded.
   */
  requestRedeploy() {
    if (!this.redeployAvailable() || !this.net?.sendConquest({ redeploy: 1 })) return false;
    clearTimeout(this._redeployCheck);
    this._redeployCheck = setTimeout(() => {
      this._redeployCheck = 0;
      if (this._disposed || !this.redeployAvailable() || this.hud.settingsOpen || this.session.gameplayInputEnabled) return;
      this.hud.openSettings();
    }, 1500);
    return true;
  }

  /** A Bastion placement the server refused (`bastion_build_refused`) for the local builder. */
  showBuildRefusal(reason) {
    const text = this.rt?.BUILD_REASON_TEXT?.[reason] || 'CANNOT BUILD HERE';
    if (!this.build?.refused?.(reason)) this.hud.bastionBanner?.(text);
  }

  resize() {
    if (!this.renderer || !this.camera) return;
    // The canvas shares the scene target's grid: no wasted HiDPI backbuffer
    // and one resample, done by the browser compositor.
    this._renderScale = this.resolution.scale;
    const size = this.post?.setSize(innerWidth, innerHeight,
      Math.min(devicePixelRatio, this.post.maxPixelRatio) * this._renderScale);
    this.renderer.setPixelRatio(size ? size.pixelRatio : Math.min(devicePixelRatio, 2));
    this.renderer.setSize(innerWidth, innerHeight);
    this.camera.aspect = innerWidth / innerHeight;
    this.camera.updateProjectionMatrix();
  }

  /**
   * Resolve the graphics tier for the next map and rebuild the post chain only
   * when its buffers or program defines differ. Called before any world
   * material compiles, never mid-match.
   */
  ensureGraphicsProfile(rt = this.rt) {
    const deviceMemory = Number(navigator.deviceMemory);
    rt.readGpuName?.(this.renderer.getContext?.());
    const profile = rt.resolveGraphicsProfile(rt.graphicsQuality(), {
      ...rt.deviceFacts?.(),
      ...rt.rendererCapabilities(this.renderer),
      touch: rt.isTouchDevice(),
      deviceMemory,
    });
    // Shadow programs are decided before any world material compiles (WorldView re-asserts it).
    this.renderer.shadowMap.enabled = profile.shadowMapSize > 0;
    // Vehicle geometry is fixed at map load like the program keys (geometry-profile.js).
    rt.setVehicleGeometryProfile?.(profile.vehicleGeometry);
    const key = JSON.stringify(profile);
    if (this.post && this._graphicsKey === key) return profile;
    this.post?.dispose();
    this.graphics = profile;
    this._graphicsKey = key;
    const memoryCap = rt.recommendedPostProcessPixelRatio(deviceMemory);
    this.post = new rt.CombatPostProcess(this.renderer, {
      enabled: !shaderDisabled,
      maxPixelRatio: memoryCap < rt.POST_PROCESS_PROFILE.maxPixelRatio ? Math.min(memoryCap, profile.renderScale) : profile.renderScale,
      reducedMotion: displaySettings().reducedMotion,
      msaa: profile.msaa,
      hdr: profile.hdr,
      bloomLevels: profile.bloomLevels,
      fxaa: profile.fxaa,
      ssao: profile.ssao,
    });
    this.resize();
    return profile;
  }

  /**
   * Wait for the match assets (the arena screen lists whatever is still
   * outstanding, followed by the mesh sectors) and build the renderer, camera
   * and local player once. Weapon and avatar templates are guaranteed to be
   * present before the first frame: the Blender library is one of the tasks.
   * `this.rt` is published last, so a constructor that throws (for example a
   * refused WebGL context) leaves nothing half-built for the retry to reuse.
   */
  async ensureRuntime() {
    await Promise.all([
      typeof loadCssChunk === 'function' ? loadCssChunk('match') : null,
      typeof ensureMapMetaLoader === 'function' ? ensureMapMetaLoader() : null,
      assets.require(MATCH_ASSETS, {
        loading: loadingScreen,
        trailing: [{ id: 'world', label: 'ARENA GEOMETRY', weight: 30 }],
        concurrency: MATCH_ASSETS.length,
      }),
    ]);
    if (this.rt || this._disposed) return this.rt;
    const rt = runtime;
    try {
      const canvas = this.input.canvas;
      // Anti-aliasing happens in the post chain's multisampled target (or FXAA);
      // a multisampled canvas would only be written by the final full-screen pass.
      this.renderer = new rt.THREE.WebGLRenderer({ canvas, antialias: false });
      // Only the fail-open direct render reaches the canvas with scene materials;
      // it shares the post chain's highlight shoulder.
      this.renderer.toneMapping = rt.THREE.NeutralToneMapping;
      // GLSL failures never throw: log them like three, record them and fail
      // open (post chain to direct rendering, patched materials to stock).
      this.shaderMonitor = new rt.ShaderErrorMonitor({
        renderer: this.renderer,
        getPost: () => this.post,
        getRoots: () => (this.worldview ? [this.worldview.scene, ...(this.worldview.characterRoots || [])] : []),
      }).install();
      this.camera = new rt.THREE.PerspectiveCamera(75, innerWidth / innerHeight, 0.05, 400);
      this.camera.fov = this.session.baseFov;
      this.ensureGraphicsProfile(rt);
      this.gpuTimer = rt.GpuTimer ? new rt.GpuTimer(this.renderer.getContext()) : null;
      this.clock = new rt.THREE.Clock();
      this.player = new rt.LocalPlayer({ input: this.input });
      this.player.setGameplayInputEnabled(this.session.gameplayInputEnabled);
    } catch (error) {
      this.player?.dispose();
      this.post?.dispose();
      this.shaderMonitor?.dispose?.();
      this.renderer?.dispose();
      this.player = this.post = this.renderer = this.camera = this.clock = null;
      this.shaderMonitor = this.graphics = this._graphicsKey = null;
      throw error;
    }
    this.rt = rt;
    return rt;
  }

  async bootLive(payload) {
    const { net, welcome, mapBytes, mapMeta, isActive, showStatus, showProgress, complete } = payload;
    this._bootBlockDeltas = [];
    joinMark('boot');
    await this.ensureRuntime();
    if (welcome?.gameMode === 'titanfall' && typeof assets !== 'undefined' && assets.get('models-extra')) {
      await assets.require(['models-extra'], { loading: loadingScreen });
    }
    joinMark('runtime');
    if (!isActive()) return;
    if (!net.isOpen()) return this.session.handleDisconnect();
    const rt = this.rt;
    // Start the light worker before the decode keeps this thread busy.
    rt?.prewarmWorldView?.(mapMeta || getMapMeta(welcome.map));
    // Let the deployment screen paint before decoding the arena.
    await new Promise(resolve => requestAnimationFrame(() => setTimeout(resolve, 0)));
    if (!isActive()) return;
    this.mapMeta = mapMeta || getMapMeta(welcome.map);
    this.player.setMapMeta(this.mapMeta);
    this.hud.setMapMeta(this.mapMeta);
    this.player.setBaseFov(this.session.baseFov);
    this.player.respawn({ ...welcome.spawn, state: 'alive', hp: 100 }, { spawnProtected: false });
    this._conquestSelfDeaths = null;

    // The Invasion client loads beside the world (prepareInvasion below).
    const invasionModule = this.mapMeta?.invasion && welcome.gameMode === 'conquest' ? import('./invasion/index.js') : null;
    invasionModule?.catch(() => {});

    // A V3 frame names its template; the map cache supplies it on a rejoin.
    try {
      deserializeWorld(mapBytes, { resolveTemplate: (fingerprint) => mapCache.get(fingerprint), mapId: welcome.map });
    } catch (error) {
      // A reference this browser cannot serve must not be announced again.
      try { if (isMapFrame(mapBytes)) mapCache.forget(parseMapFrame(mapBytes).fingerprint); } catch { /* malformed frame */ }
      throw error;
    }
    for (const snapshot of net.latestSnapshots) {
      applySnapshotBlocks(snapshot, this._world);
      this.queueAuthoritativeSnapshot(snapshot);
    }
    // The ring only holds the last RING_LEN ticks; every delta that arrived
    // while booting is buffered in full and replayed last (latest writer wins).
    const bootBlocks = this._bootBlockDeltas || [];
    this._bootBlockDeltas = null;
    for (const blocks of bootBlocks) applySnapshotBlocks({ blocks }, this._world);
    joinMark('decoded');
    if (!net.isOpen()) return this.session.handleDisconnect();

    showStatus('building voxel mesh…', 'ok');
    const graphics = this.ensureGraphicsProfile();
    const yieldControl = () => new Promise(resolve => requestAnimationFrame(() => setTimeout(resolve, 0)));
    // Mesh pieces (roofs, towers, lattices; render-only, engine/mesh-pieces): built once per join in slices, from the
    // map's pristine template where the frame names one (the client's own state keeps no template), so every client
    // builds the same pieces whatever damage it joined into: a piece draws only while its cells are as generated, so
    // destroyed cells show their voxel body and a restore (rematch) brings the piece back. The live world is the
    // fallback for plain map bytes.
    const meshPieces = await rt.WorldView.buildMeshPieces(this._world, this.mapMeta?.id ?? welcome.map, graphics, {
      param: this._piecesParam, mapBytes, resolveTemplate: (fingerprint) => mapCache.get(fingerprint), yieldControl, isActive,
    });
    joinMark('pieces');
    if (!isActive()) return;
    if (!net.isOpen()) return this.session.handleDisconnect();
    this.worldview = new rt.WorldView({
      getBlock,
      shapeAt,
      getBlockDamage: (x, y, z) => net.getBlockDamage(x, y, z),
      voxels: worldBlocks,
    }, this.mapMeta, { graphics, renderer: this.renderer, meshPieces });
    sfx.setWorld(this._world);
    this.camera.far = this.worldview.renderDistanceProfile?.cameraFar ?? 400;
    this.camera.updateProjectionMatrix();
    this._conquestGroundFogDensity = this.worldview.scene.fog.density;
    // Battlefields (Frontier, Redrock Canyon) thin the fog for aircraft in flight.
    this._battlefieldFog = isBattlefieldMap(this.mapMeta?.id);
    this.worldview.setViewPosition(welcome.spawn);
    this.post.setGrade(this.worldview.palette.grade);
    joinMark('worldview');
    await this.worldview.ready({ isActive, onProgress: showProgress, yieldControl });
    if (!isActive()) return;
    if (!net.isOpen()) return this.session.handleDisconnect();
    this.worldview.setGameMode(welcome.gameMode);
    joinMark('world');

    showStatus('preparing your loadout…', 'ok');
    this.liveEffectsGroup = new rt.THREE.Group();
    this.liveAvatarsGroup = new rt.THREE.Group();
    this.worldview.scene.add(this.liveEffectsGroup, this.liveAvatarsGroup);
    // Hulls fit their ground attitude from the voxel support; one shake bus serves
    // the vehicle and the infantry camera.
    this.vehicleView = new rt.VehicleView({ getBlock });
    this.cameraShake = new rt.CameraShake({ reducedMotion: displaySettings().reducedMotion });
    // Conquest: the river corridor drives the wading cue; the lazy Conquest sound bank decodes in the background.
    this.vehicleAudio = new rt.VehicleAudio(sfx, { getBlock, river: welcome.gameMode === 'conquest' ? rt.conquestPlanFor(welcome.map).river : null });
    // The low graphics tier (phones, weak laptops) decodes one take per group: about 58 instead of 85 MB of PCM.
    if (welcome.gameMode === 'conquest') {
      void sfx.loadConquestBank?.(graphics.tier === 'low' ? rt.CONQUEST_SAMPLE_MANIFEST_LITE : rt.CONQUEST_SAMPLE_MANIFEST);
    } else {
      void sfx.loadStructureBank?.(rt.STRUCTURE_SAMPLE_MANIFEST);
      this.mapSoundscape = new rt.MapSoundscape({ engine: sfx.objectiveAudio().engine,
        mapId: this.mapMeta?.id ?? welcome.map, getBlock });
    }
    this.worldview.scene.add(this.vehicleView.group);
    // One shared particle field (2 draws): structure collapse dust in every mode; Conquest adds
    // vehicle FX, destruction and the world ambience (the other modes need far fewer slots).
    this.particleField = new rt.ParticleField({ scene: this.liveEffectsGroup,
      capacity: welcome.gameMode === 'conquest' ? rt.particleCapacityForTier(graphics.tier) : Math.min(2048, rt.particleCapacityForTier(graphics.tier)) });
    if (welcome.gameMode === 'conquest') {
      this.worldview.dynamicShadows?.addCasterRoot(this.vehicleView.group, { coarse: true });
      this.worldview.addCharacterRoots(this.vehicleView.lightingRoot());
      this.conquestAmbience = new rt.ConquestAmbience({ scene: this.worldview.scene, fx: this.particleField,
        mapMeta: this.mapMeta, weather: this.worldview.weather || 'golden', getBlock,
        onArtillery: (pos) => this.conquestSoundscape?.artillery(pos) });
      this.conquestSoundscape = new rt.ConquestSoundscape({ audio: sfx.conquestAudio(), weather: this.worldview.weather || 'golden', mapId: this.mapMeta?.id,
        wrecks: this.conquestAmbience.sources?.wrecks ?? [] });
      // Dynamic weather (match.conquest.wx): sky, fog, light, rain, wet ground and lightning, uniform-only.
      if (this.worldview.weather) {
        this.weatherView = new rt.ConquestWeatherView({ worldview: this.worldview, post: this.post, graphics,
          onThunder: (strike) => this.conquestSoundscape?.thunder(strike) });
      }
    }
    this.vehicleController = new rt.VehicleController({ camera: this.camera,
      conquestMeta: this.mapMeta?.conquest,
      raycast: (origin, direction, distance) => this.worldview.pickCameraRay(origin, direction, distance),
      inputBlocked: () => !this.session.gameplayInputEnabled || this.input.wheelActive || this.input.uiCaptured,
      cameraShake: this.cameraShake, getBaseFov: () => this.session.baseFov,
    });
    this.fpvPilot = new rt.FpvPilot({ getBlock });
    // Launch and link-loss presentation of the own drone: the handset up, static, SIGNAL LOST, the handset down.
    this.fpvTransition = new rt.FpvTransition();
    this._fpvFrozen = { position: new rt.THREE.Vector3(), quaternion: new rt.THREE.Quaternion(), fov: 75, ok: false };
    // Hold-to-use interaction animations (plant, defuse, revive, repair): the own hands, and the charges in the world.
    this.interactAnim = new rt.InteractAnim();
    this.conquestHud = new rt.ConquestHud(document.body, {
      mapId: this.mapMeta?.id ?? welcome.map,
      onInteract: () => this.session.gameplayInputEnabled && this.vehicleController?.queueInteract(),
      onDeploy: (choice) => this.net?.sendConquest({ deploy: choice }),
      onDeployOpen: () => this.input.exit(),
      onSpot: () => this.net?.sendConquest({ spot: 1 }),
      contacts: () => this.invasion?.contacts() ?? null,
      onMortar: () => this.requestDeployable(),
      onSupport: (intent) => this.net?.sendConquest({ support: intent }),
      // Comm rose picks and full-map squad orders (docs/conquest.md "Squad orders and the comm rose").
      onComm: (comm) => this.net?.sendConquest({ comm }),
      onOrder: (order) => this.net?.sendConquest({ order }),
      // The rose and the map's order cursor own the aim while up: look and fire pause.
      onCapture: (capture) => this.input?.setUiCapture?.(capture),
      onRadio: () => this.objectiveCues?.radio?.(),
      onClusterCue: phase => sfx.clusterCue(phase),
      combatHud: this.hud.combat,
      inputEnabled: () => this.session.gameplayInputEnabled && !this.input.wheelActive,
      shellRaycast: (origin, direction, distance) => this.worldview?.pickSolidRay(origin, direction, distance) ?? null,
      // XP progress toward locked classes (display only; unlocks come from the server's kit_unlocks).
      careerProfile: () => career?.profile ?? null,
      // The killcam replay plays first; the deploy screen opens when it ends or is skipped.
      replayHold: () => !!(this.killcam?.active || this.killcam?.pending),
    });
    if (this._ownKitUnlocks) this.conquestHud.handleEvent(this._ownKitUnlocks, this.myId);
    // First-match tips (docs/conquest.md, "Tips for the first matches"); null outside Conquest, silent in Invasion.
    this.conquestTips = rt.ConquestTips.create(document.body, {
      mode: welcome.gameMode,
      hud: this.conquestHud,
      selfId: () => this.myId,
      inputEnabled: () => this.session.gameplayInputEnabled && !this.input.wheelActive,
      visible: point => !this.smokeObscures(this.camera.position, { x: point[0], y: point[1], z: point[2] })
        && rt.isWorldPointVisible(this._world, this.camera, point, 0.6),
    });
    // Pings in the team modes without Conquest's own comms (docs/pings.md); null elsewhere.
    this.teamPings = rt.TeamPingsHud.create(document.body, {
      mode: welcome.gameMode,
      subscribe: handler => net.on('pings', handler),
      onPing: call => net.sendPing(call),
      onCapture: capture => this.input?.setUiCapture?.(capture),
      onLine: line => this.hud.combat.pingCalled(line),
      onSound: () => sfx.fieldCue('radar_ping'),
      inputEnabled: () => this.session.gameplayInputEnabled && !this.input.wheelActive,
      selfId: () => this.myId,
      positionOf: id => this.roster?.positionOf(id) ?? null,
    });
    // The Conquest deploy screen replaces the spectator overlay while dead.
    this.hud.spectator.setSuppressed(welcome.gameMode === 'conquest');
    if (welcome.gameMode === 'conquest') {
      const audio = sfx.objectiveAudio?.();
      this.objectiveCues = rt.createObjectiveCues({ audioContext: audio?.engine ?? null, announcer: audio?.announcer ?? null,
        bank: sfx.conquestAudio?.() ?? null, flagZones: this.mapMeta?.conquest?.flags ?? null, mapId: this.mapMeta?.id ?? null });
    }
    this.worldview.dynamicShadows?.addCasterRoot(this.liveAvatarsGroup, { coarse: true });
    this.effects = new rt.Effects(this.liveEffectsGroup, this.camera, getBlock, {
      mapId: this.mapMeta?.id,
      rim: this.worldview.rim,
      atlas: this.worldview.atlas,
      // RIPTIDE discs home on their owner: the local body or a presented remote avatar.
      getEntityPosition: (id) => {
        if (id === this.myId) {
          const pos = this.player.pos;
          return { x: pos.x, y: pos.y, z: pos.z };
        }
        return this.roster?.positionOf(id) || null;
      },
      // RIPTIDE out-leg seeking: the living, presented bodies a disc may bend onto.
      // Authority owns the real turn and corrects any mismatch with its disc syncs.
      getGlaiveSeekBodies: (disc) => this.glaiveSeekBodies(disc.own ? this.myId : disc.ownerId),
      // Bullet impact sounds per surface (silent unless the Conquest sound bank has decoded).
      onWallImpact: (surface, pos) => sfx.bulletImpact?.(surface, pos),
      // Bolt wall-ricochet zap / RIPTIDE bounce tink: client-derived from the shared
      // integrators' bounced flag.
      onBounce: (x, y, z, type) => (type === 'glaive'
        ? sfx.glaiveCue?.('bounce', { pos: [x, y, z] })
        : sfx.arcZap?.([x, y, z])),
      // RIPTIDE: positional whirr per airborne disc; the local "vwomp" as an own disc turns.
      onGlaiveFlight: (disc) => sfx.glaiveFlight?.(disc.id, [disc.x, disc.y, disc.z],
        { phase: disc.phase, velocity: [disc.vx, disc.vy, disc.vz] }),
      // AT MINE arming click at the mine.
      onMineArmed: (mine) => sfx.atMineArm?.([mine.x, mine.y, mine.z]),
      onGlaiveFlip: (detail) => {
        sfx.glaiveCue?.('return');
        // The horns flare and the view leans toward the own disc as it turns home.
        this.rig?.glaiveReturn({ world: detail, all: false });
      },
    });
    if (welcome.gameMode === 'conquest' || welcome.gameMode === 'titanfall') this.vehicleDestructionFX = new rt.VehicleDestructionFX(this.liveEffectsGroup, {
      explosions: this.effects.projectiles.explosions, camera: this.camera, getBlock,
      quality: graphics.tier,
      getFragments: (id, options) => this.vehicleView?.destructionFragments(id, options),
      fx: this.particleField, sfx, cameraShake: this.cameraShake,
    });
    this.effects.impacts.setBreakField(this.particleField, graphics.tier);
    // Structural collapses in every mode (docs/structural-physics.md): proxies and falling
    // chunks share the terrain mesher and materials, dust the particle field, chips the impacts.
    this.structureFx = new rt.StructureFx({ parent: this.liveEffectsGroup, mesher: this.worldview.chunkStore, getBlock,
      dimensions: this.worldview.dimensions, fx: this.particleField, chips: this.effects.impacts, audio: sfx,
      cameraShake: this.cameraShake, getCamera: () => this.camera, tier: graphics.tier });
    // Conquest Iron Bridge collapse: groans, grit and the river burst around the structural fall.
    if (welcome.gameMode === 'conquest') this.bridgeFx = new rt.BridgeFx({ audio: sfx, cameraShake: this.cameraShake,
      getCamera: () => this.camera, fx: this.particleField });
    // Conquest map events (docs/conquest.md "Map events"): each event's world effects and the generic strike.
    if (welcome.gameMode === 'conquest') this.mapEventFx = new rt.MapEventFx({ audio: sfx, cameraShake: this.cameraShake,
      getCamera: () => this.camera, fx: this.particleField, scene: this.worldview.scene, tier: graphics.tier });
    // The own bandage and resupply sounds (docs/audio/conquest-sfx.md).
    this.supplyAudio = new rt.SupplyAudio(sfx, { classic: welcome.gameMode !== 'conquest' });
    if (welcome.gameMode === 'snd') this.sndAudio = new rt.SndAudio(sfx);
    this.interactProps = new rt.InteractProps({ scene: this.worldview.scene });
    this.worldview.scene.add(this.camera);
    this.ownBody = rt.makeFirstPersonBody();
    this.worldview.scene.add(this.ownBody.group);
    this.player.setFirstPersonBody(this.ownBody);
    this.rig = new rt.ViewmodelRig(this.camera);
    const effects = this.effects;
    this.rig.onShellEject = ({ pos, vel }) => effects.spawnBrass(pos, vel);
    rt.attachMuzzleBridge(this.effects, this.rig);
    this.weapon = new rt.WeaponState({
      rig: this.rig,
      audio: sfx,
      effects: this.effects,
      network: {
        isCurrentGeneration: (generation) => generation === this._loopGeneration,
        isRunning: () => this.running,
      },
      feedback: {
        addExhaustion: (amount) => this.player.addExhaustion(amount),
        addRecoil: (...args) => this.player.addRecoil(...args),
      },
    });
    this.weapon.resetToLoadout();
    this.weapon.setLoadout(welcome.weaponLoadout);
    this.rig.setMastery(welcome.mastery);
    this.hud.setupWeaponWheel({
      onPick: (slot) => this.weaponWheel.commit(slot),
      onCancel: () => this.weaponWheel.close(),
    });
    this.grenadePouch.setup();
    this.rig.setWeapon(WEAPON_IDS[this.weapon.slot]);
    this.rig.onReloadClick = (step) => sfx.reloadClick(step, WEAPON_IDS[this.weapon.slot]);
    this.rig.onBoltClack = (step) => sfx.cycleClick(step, WEAPON_IDS[this.weapon.slot]);
    this.rig.onGrenadeCue = ({ cue, charge }) => {
      if (cue === 'pin') sfx.grenadePin();
      else if (cue === 'ignite') sfx.molotovIgnite();
      else if (cue === 'draw') sfx.grenadeDraw();
      else if (cue === 'ready') sfx.grenadeReady();
      else if (cue === 'cancel') sfx.grenadePinBack();
      else if (cue === 'clamp') sfx.claymoreClamp();
      // The hands delay a quick tap's whoosh past its pin click.
      else if (cue === 'throw') sfx.grenadeThrow(charge);
    };
    this.muzzleLights = new rt.MuzzleLights(this.worldview.scene);
    // Mounted-weapon, hull-hit, countermeasure and locomotion FX; built before warm-up
    // so its decal, sprite and particle programs compile with the scene.
    if (welcome.gameMode === 'conquest' || welcome.gameMode === 'titanfall') this.vehicleFx = new rt.VehicleFx({ fx: this.particleField, vehicleView: this.vehicleView,
      sfx, cameraShake: this.cameraShake, getBlock, tracers: this.effects.tracers, muzzleLights: this.muzzleLights,
      scene: this.liveEffectsGroup });
    this.roster = new rt.AvatarRoster({
      mapId: this.mapMeta?.id ?? welcome.map,
      getBlock,
      scene: this.liveAvatarsGroup,
      batchBodies: welcome.gameMode !== 'titanfall',
      gore: (event, options) => this.effects?.gore(event, options),
      getMyId: () => this.myId,
      landing: (remote, intensity, body) => sfx.landing(intensity, {
        body, surface: footstepSurfaceAt(getBlock, remote), pos: [remote.x, remote.y, remote.z],
      }),
      waterMovement: (remote, cue) => sfx.waterMovement(cue, { pos: [remote.x, remote.y, remote.z] }),
      footstep: (remote, volume, avatar) => sfx.footstep(volume, {
        pos: [remote.x, remote.y, remote.z], body: avatar,
        surface: footstepSurfaceAt(getBlock, remote),
      }),
      // Positional engine drone per alive vehicle row; stopped when the row dies or leaves.
      vehicle: (id, pos, kind) => (pos ? sfx.vehicleLoop?.(id, pos, kind) : sfx.stopVehicleLoop?.(id)),
    });
    this.roster.addWarmupBody();
    // Bastion build mode: the ghost lives in the world scene, the purchase rides the buy path.
    this.build = rt.BuildController ? new rt.BuildController({
      input: this.input,
      getBlock,
      getWorldview: () => this.worldview,
      getCamera: () => this.camera,
      getPlayer: () => this.player,
      getMatch: () => this.matchState,
      getSelfRow: () => this.selfRow,
      getMapMeta: () => this.mapMeta,
      purchase: (action, item, cell, facing) => this.hud.purchaseBastion(action, item, cell, facing),
      isBuyMenuOpen: () => this.hud.isBuyMenuOpen(),
      inputEnabled: () => !!this.session.gameplayInputEnabled,
    }) : null;
    this.hud.setStructureCallback((kind) => { this.build?.select(kind); });
    rt.attachRemoteMuzzleBridge(this.effects, () => this.roster);
    this.roster.setBurnFX(this.effects.flames);
    this.roster.setVehicleFx(this.particleField);
    this.killcam = new rt.Killcam({ scene: this.worldview.scene, getBlock, worldview: this.worldview,
      mapBytes: worldBlocks(), blockDamage: [...net.blockDamage.values()], mapId: this.mapMeta?.id,
      terrainTime: net.latestSnapshots.at(-1)?.serverNow ?? -Infinity, audio: sfx, now: nowMs,
      // The replay shows recorded terrain: live collapse proxies give their cells back first.
      onActivate: () => this.structureFx?.clear(), structureTier: graphics.tier,
      // Conquest hulls and Titanfall titans replay in their own view; titanfall pilots pose through the mode client.
      createVehicleView: (options) => new rt.VehicleView(options),
      batchBodies: welcome.gameMode !== 'titanfall',
      presentation: (options) => this.titanfall?.createReplayPresentation?.({ ...options, THREE: rt.THREE }) ?? null });
    // The scene of the match plays through the killcam; the result waits for it.
    this.matchScene = new rt.MatchScene({ killcam: this.killcam, reducedMotion: () => displaySettings().reducedMotion,
      cosmeticsOf: id => this.playersCache?.find(row => row.id === id)?.cosmetics ?? null });
    this.hud.setupMatchScene((match, serverNow) => this.matchScene?.holds(match, serverNow) === true);
    this.deathFade = new rt.DeathFade();
    this._deathAt = null;
    this.worldview.addCharacterRoots?.(this.liveAvatarsGroup, this.rig.root, this.killcam.actors);
    this.worldview.addNearCharacterRoots?.(this.ownBody.group);
    this.worldview.dynamicShadows?.addCasterRoot(this.killcam.group, { coarse: true });
    this.spectator = new rt.SpectatorCamera({
      camera: this.camera,
      raycast: (origin, direction, distance) => (
        this.worldview?.pickCameraRay(origin, direction, distance)
      ),
      now: nowMs,
      onPresent: (state) => this.hud.setSpectatorState(state),
    });
    this.hud.setupSpectator({
      onCycle: (direction) => this.spectator?.cycle(direction),
    });
    this.feedback = new rt.CombatFeedback({
      effects: this.effects,
      sfx,
      hud: this.hud,
      roster: this.roster,
      player: this.player,
      getMyId: () => this.myId,
      getPlayersCache: () => this.playersCache,
      getSelfRow: () => this.selfRow,
      isRunning: () => this.running,
      camera: this.camera,
      world: this._world,
      respawnLocal: (row) => this.respawnLocal(row),
      onLocalMine: () => this.rig?.pickaxeContact(),
      onLocalMeleeHit: () => this.rig?.pickaxeContact(),
      onLocalFlinch: (strength) => this.rig?.flinch(strength),
      onLocalDeath: (_transition, killerId) => {
        this._deathAt = nowMs();
        this.weapon?.deathReset();
        this.session.syncGameplayInput();
        // Fallback chase view if there is not enough recorded history.
        if (killerId && killerId !== this.myId) this.spectator?.focusKiller(killerId);
      },
    });
    this.runHud = new RunHud({ getMyId: () => this.myId });
    // Titanfall client registry (docs/titanfall.md §8.1): fetched only for titanfall matches.
    if (welcome.gameMode === 'titanfall') {
      const titanfallClient = await rt.loadTitanfallClient();
      if (!isActive()) return;
      this.titanfall?.dispose();
      this.titanfall = titanfallClient.create(this);
      // Portrait programs and the hidden pilot-weapon models the shader warm-up below links.
      await this.titanfall.prepare?.();
      if (!isActive()) return;
    }

    if (invasionModule) {
      await this.prepareInvasion(invasionModule, yieldControl, isActive);
      if (!isActive()) return;
    }

    // renderer.compile never runs scene.onBeforeRender: apply the Frontier far-fade
    // defines to roots added after the WorldView before they are warmed.
    this.worldview.syncFarFog();
    joinMark('loadout');
    showStatus('warming up shaders…', 'ok');
    // Bastion enemy paint (vehicles and role armour) links before the first spawn;
    // as a character root it gets the same lighting patch as the real enemies.
    const enemyRig = welcome.gameMode === 'bastion' ? this.roster.warmupRoot() : null;
    this.shaderWarmup = await rt.warmShaders({
      renderer: this.renderer, scene: this.worldview.scene, camera: this.camera,
      post: this.post, characterRoots: [...(this.worldview.characterRoots || []), ...(enemyRig ? [enemyRig] : [])],
      shadows: this.worldview.dynamicShadows,
      expectMaterials: welcome.gameMode === 'conquest'
        ? [...rt.VEHICLE_WARMUP_MATERIALS, ...(isBattlefieldMap(this.mapMeta?.id) ? rt.WORLD_WARMUP_MATERIALS : [])] : null,
    });
    joinMark('shaders');
    if (!isActive()) return;
    this.worldview?.releaseShaderWarmup?.();
    if (!net.isOpen()) return this.session.handleDisconnect();

    complete({
      activateLive: () => { this.running = true; joinMark('running'); this.clock.start(); this.frameRate.reset(); this.resetPerformance(); renderAssetStatus(); },
      flushQueuedSnapshots: () => {
        if (welcome.gameMode === 'conquest') {
          const { breaks } = this.effects.impacts;
          void breaks.enableFragments(graphics.tier).then(() => rt.linkLater(this, breaks.rigid?.mesh));
          this.structureFx.resumeFalls(welcome.falling, this._pendingAuthoritativeSnapshots, net.latestSnapshots.at(-1)?.serverNow);
        }
        this.flushPendingAuthoritativeSnapshots();
      },
      consumeLatestAuthoritativeState: () => this.consumeLatestAuthoritativeState(),
      startLoop: () => {
        matchRecorder.begin();
        // Apply visual-debug overrides after authoritative boot reconciliation
        // and input reset so every weapon/ADS URL produces the requested view.
        if (debugMode) {
          const debugSlot = WEAPON_IDS.indexOf(debugWeapon);
          if (debugSlot >= 0) this.weapon.forceWeapon(debugSlot, {
            mode: this.matchState?.mode,
            owned: this.selfRow?.owned,
          });
          this.input.wantAdsHeld = debugAds;
        }
        this.loop(++this._loopGeneration);
      },
    });
  }

  /** Mirror the server's mastery filter so the LED never shows a kill the career will not count. */
  bumpStattrak(event) {
    if (!WEAPON_IDS.includes(event.w) || this.matchState?.mode === 'training') return;
    const victim = Array.isArray(this.playersCache) ? this.playersCache.find(row => row?.id === event.victim) : null;
    if (!victim || victim.bot) return;
    if (this.selfRow?.team && victim.team === this.selfRow.team) return;
    this.rig?.noteKill?.(event.w, event.hs === true);
  }

  /**
   * A live match takes the snapshots that arrive between two frames as one: the newest state
   * with every event and block edit. On a slow computer that is several per frame. A tab
   * without frames gets them in batches.
   */
  receiveTick(snapshot, phase) {
    if (!this.running || phase !== 'live') { this.handleTick(snapshot, phase); return; }
    this._receivedTicks.push(snapshot);
    if (document.hidden || this._receivedTicks.length >= 30) this.consumeReceivedTicks();
  }

  consumeReceivedTicks() {
    const ticks = this._receivedTicks;
    if (!ticks?.length) return;
    this._receivedTicks = [];
    try { this.handleTick(mergeTicks(ticks)); } catch (error) { console.error(error); }
  }

  handleTick(snapshot, phase = this.session.phase) {
    // Conquest kit unlocks are announced once at join, often while the map still
    // loads (no HUD yet, and the event ring is short): keep the newest own one.
    for (const event of Array.isArray(snapshot?.events) ? snapshot.events : []) {
      if (event?.kind === 'kit_unlocks' && String(event.id) === String(this.myId)) this._ownKitUnlocks = event;
    }
    // Until bootLive decodes the arena its terrain deltas are buffered, since
    // the map bytes would overwrite them; bootLive replays the buffer after.
    if (this._bootBlockDeltas) {
      if (snapshot?.blocks?.length) this._bootBlockDeltas.push(snapshot.blocks);
    } else {
      // Collapse proxies take over the cells this snapshot's structure events move, before
      // its deltas remove them from the terrain (fx/structure-fx.js). Not during a replay.
      if (this.running && phase === 'live' && !this.killcam?.active) this.structureFx?.receive(snapshot);
      applySnapshotBlocks?.(snapshot, this._world);
    }
    if (phase === 'booting') this.queueAuthoritativeSnapshot(snapshot);
    else if (this.running && phase === 'live') this.consumeAuthoritativeSnapshot(snapshot);
  }

  queueAuthoritativeSnapshot(snapshot) {
    if (snapshot && typeof snapshot === 'object') this._pendingAuthoritativeSnapshots.push(snapshot);
  }

  flushPendingAuthoritativeSnapshots() {
    const pending = this._pendingAuthoritativeSnapshots;
    this._pendingAuthoritativeSnapshots = [];
    for (const snapshot of pending) this.consumeAuthoritativeSnapshot(snapshot);
  }

  consumeLatestAuthoritativeState() {
    const snapshots = this.net?.latestSnapshots;
    this.consumeAuthoritativeSnapshot(Array.isArray(snapshots) && snapshots.length
      ? snapshots[snapshots.length - 1]
      : null);
  }

  consumeAuthoritativeSnapshot(snapshot) {
    if (!snapshot || typeof snapshot !== 'object') return;
    if (Number.isFinite(snapshot.snapSeq) && this._lastConsumedSnapSeq !== null &&
        snapshot.snapSeq <= this._lastConsumedSnapSeq) return;
    if (Number.isFinite(snapshot.snapSeq)) this._lastConsumedSnapSeq = snapshot.snapSeq;

    this.killcam?.history.record(snapshot);
    const players = Array.isArray(snapshot.players) ? snapshot.players : [];
    const presented = Object.freeze(players.map((row) => Object.freeze({
      ...row,
      local: row.id === this.myId,
    })));
    const self = players.find((row) => row.id === this.myId) || null;
    const match = snapshot.match && typeof snapshot.match === 'object' ? snapshot.match : null;
    const previousMatch = this.matchState;
    // A killed player's replay is set up before the mode HUDs read this snapshot: Conquest's deploy
    // screen and the Titanfall loadout then wait for it instead of opening under it (the replay
    // itself waits for the local head flight and its cut to black).
    const killEvent = Array.isArray(snapshot.events)
      ? snapshot.events.find((event) => event?.kind === 'kill' && event.victim === this.myId) || null : null;
    if (killEvent && self?.state === 'dead' && this.player?.alive) {
      this.killcam?.start(killEvent, match?.mode, { delayMs: this.rt.DEATH_HEAD.introMs });
    }
    this.matchState = match;
    if (match?.conquest?.invasion || this._invasionLoad) this.syncInvasion(snapshot);
    this.worldview?.setMatch(match, Number.isFinite(snapshot.serverNow) ? snapshot.serverNow : undefined);
    // Conquest weather (shared/conquest-weather.js): one decode feeds the view, the soundscape and the canopy.
    const weather = match?.mode === 'conquest' ? this.rt?.decodeConquestWeather?.(match?.conquest?.wx) ?? null : null;
    this.weatherView?.set(weather);
    this.conquestSoundscape?.setWeather?.(weather);
    // Conquest flags draw team-relative colours (own blue, enemy orange).
    this.worldview?.setViewerTeam?.(self?.team ?? null);
    this.worldview?.tttTraps?.sync(self?.ttt?.traps || []);
    this.worldview?.setPowerups(snapshot.powerups);
    this.selfRow = self;
    this.supplyAudio?.sync(self, { match, mapMeta: this.mapMeta, events: snapshot.events });
    this.vehicleView?.sync(snapshot.vehicles, players, self, { events: snapshot.events, snapSeq: snapshot.snapSeq });
    // After the first spawn the hulls on the map mesh their wreck and fragment variants when idle.
    if (self?.state === 'alive' && this.running && this.vehicleView && !this.vehicleView.prewarmStarted) this.vehicleView.prewarmGeometry();
    this.vehicleDestructionFX?.sync(snapshot.vehicles);
    // Conquest and Breakthrough carry bandages; every other mode the one full-heal medkit.
    if (this.player?.medkit) this.player.medkit.rules = medkitRulesFor(match?.mode);
    if (this.player?.physics) {
      this.player.physics.vehicleColliders = Array.isArray(snapshot.vehicles) ? snapshot.vehicles : [];
      // Conquest predicts the parachute and ejection seat (shared/parachute.js).
      this.player.physics.airRules = match?.mode === 'conquest';
      // Conquest weather: the canopy drifts with the server's wind (shared/conquest-weather.js).
      this.player.physics.chuteDrift = weather?.drift ?? null;
      // Titanfall pilot movement hooks (shared/pilot-movement.js).
      this.player.physics.pilotRules = match?.mode === 'titanfall';
    }
    this.vehicleController?.sync({ self, vehicles: snapshot.vehicles, players: snapshot.players, enabled: match?.mode === 'conquest' || match?.mode === 'titanfall' });
    // The own FPV drone in the air (Conquest Engineer): the camera and the keys go to it.
    this.fpvPilot?.sync({ self, vehicles: snapshot.vehicles, myId: this.myId, enabled: match?.mode === 'conquest' && !this.vehicleController?.active });
    // A cut from a hit on the operator keeps the SIGNAL LOST frame short (he is under fire).
    for (const event of Array.isArray(snapshot.events) ? snapshot.events : []) {
      if (event?.kind === 'fpv' && event.state === 'cut' && String(event.id) === String(this.myId)) this.fpvTransition?.noteCut(event.reason);
    }
    // Other operators hold their handset while their drone flies.
    this.roster?.setFpvPilots?.(match?.mode === 'conquest' ? snapshot.vehicles : null);
    // Before this.serverNow advances: the tick's step is the authoritative clock delta.
    this.titanfall?.tick(snapshot, Number.isFinite(snapshot.serverNow) && Number.isFinite(this.serverNow)
      ? Math.max(0, (snapshot.serverNow - this.serverNow) / 1000) : 0);
    this.conquestHud?.update({ match, mapMeta: this.mapMeta, self, players, vehicles: snapshot.vehicles, camera: this.camera,
      nearbyVehicle: this.vehicleController?.nearest, vehicleController: this.vehicleController, fpvPilot: this.fpvPilot,
      nowMs: Number.isFinite(snapshot.serverNow) ? snapshot.serverNow : undefined });
    this.objectiveCues?.syncMatch(match, self?.team, self);
    if (match?.mode === 'ttt') this.tttControls ??= new this.rt.TttControls(this);
    if (match?.mode === 'bastion') this.bastionStragglers ??= new this.rt.BastionStragglers();
    this.tttControls?.sync(match,self,players);
    this.rig?.setCosmetics(self?.cosmetics);
    // In a match the crosshair follows the server's loadout, not the menu's careerView.
    if (self?.cosmetics && self.cosmetics.reticle !== this._liveReticle) {
      this._liveReticle = self.cosmetics.reticle;
      applyReticle(this._liveReticle);
    }
    this.ownBody?.setCosmetics(self?.cosmetics);
    if (self?.state !== 'dead' && !this.matchScene?.clip) this.killcam?.stop();
    this.playersCache = presented;
    this._tttSnapshotAt = performance.now();
    this.serverNow = Number.isFinite(snapshot.serverNow) ? snapshot.serverNow : null;
    this.effects?.syncFireFields?.(snapshot.fireFields, this.serverNow);
    this.effects?.syncMines?.(snapshot.mines, this.myId);
    this.smokeFields = copySmokeFields(snapshot.smokeFields);
    this.smokeObservedAt = nowMs();
    this.spectator?.sync({ self, players: presented, match, serverNow: this.serverNow });

    const events = Array.isArray(snapshot.events) ? snapshot.events : [];
    const deathEvent = events.find((event) => event?.kind === 'kill' && event.victim === this.myId) ||
      events.find((event) => event?.kind === 'die' && event.id === this.myId) || null;
    let hitEvent = null;
    for (let index = events.length - 1; index >= 0; index--) {
      if (events[index]?.kind === 'hit' && events[index].victim === this.myId) {
        hitEvent = events[index];
        break;
      }
    }
    // Conquest: a body the server holds on the deploy screen before a spawn (join, bot takeover,
    // rematch) never died, and neither did a TTT mid-round joiner: no death event and no new death
    // on its row, so no death presentation.
    const selfDeaths = self ? self.deaths | 0 : null;
    if ((match?.mode === 'conquest' || match?.mode === 'ttt') && self?.state === 'dead' && !deathEvent && this.player.alive
        && !(Number.isFinite(this._conquestSelfDeaths) && selfDeaths > this._conquestSelfDeaths)
        && this.player.holdUnspawned?.()) {
      this.weapon?.deathReset();
      this.session.syncGameplayInput();
    }
    this._conquestSelfDeaths = selfDeaths;
    const reconciled = this.player.reconcile(self, snapshot.snapSeq, {
      deathEvent,
      impact: hitEvent,
      id: this.myId,
      killerPos: deathEvent?.killer ? players.find((row) => row.id === deathEvent.killer) || null : null,
    });
    // Titanfall (§3.4 deploy): a player held off the field until DEPLOY (join, match start) never
    // died, so there is no death presentation; the spectator view sits behind the loadout screen.
    const heldForDeploy = reconciled.transition?.kind === 'death' && !deathEvent && match?.mode === 'titanfall'
      && Array.isArray(self?.tf) && (self.tf[3] & TITANFALL_PLAYER_FLAGS.staged) !== 0;
    if (heldForDeploy) {
      this.player.deathHead?.stop?.();
      this.weapon?.deathReset();
      this.session.syncGameplayInput();
    } else if (reconciled.transition?.kind === 'death') {
      this.feedback?.presentLocalDeath(
        deathEvent?.killer || null,
        reconciled.transition,
        deathEvent?.kind === 'kill' ? deathEvent : null,
      );
    } else if (reconciled.transition?.kind === 'respawn') {
      this.weapon?.respawn({ mode: match?.mode, weapon: self?.weapon });
      this.feedback?.presentLocalRespawn();
      this.session.restoreGameplayFocus();
    }
    if (self && this.weapon) {
      this.weapon.reconcileServer({
        minigun: self.minigun, glaive: self.glaive, attachments: self.attachments,
        quarryBlock: self.quarryBlock, quarryInputSeq: self.quarryInputSeq,
        quarryShot: this.weapon.isCharging && this.weapon.def.id === 'quarry'
          ? events.find(ev => ev?.kind === 'shoot' && ev.id === this.myId && ev.w === 'quarry') : null,
        mag: self.mag,
        reserve: self.reserve,
        chaosUpgrades: self.chaosUpgrades,
        bastionUpgrades: self.bastionUpgrades,
        mode: match?.mode,
        owned: self.owned,
        weapon: self.weapon,
        reloading: self.reloading,
        reloadAck: self.reloadAck,
        reloadState: self.reloadState,
        alive: this.player.alive,
      });
    }
    const purchased = this.session.confirmPurchase(self);
    if (purchased && this.weapon) {
      const slot = WEAPON_IDS.indexOf(purchased);
      if (slot >= 0) this.weapon.forceWeapon(slot, { mode: match?.mode, owned: self?.owned });
    }
    this.hud.setMatchState(match, self, presented, this.serverNow);
    this.runHud?.setMatch(match);
    this.session.syncBuyMenuState();
    if (previousMatch && previousMatch.phase !== 'post' && match?.phase === 'post' && match.winner != null) {
      const winner = players.find(row => row.id === match.winner) ||
        players.filter(row => row.team === match.winner && !row.bot)
          .sort((a, b) => (b.kills || 0) - (a.kills || 0) || String(a.id).localeCompare(String(b.id)))[0];
      sfx.playCosmetic(winner?.cosmetics?.sound, 'victory');
    } else if (previousMatch?.phase === 'post' && match?.phase !== 'post') sfx.stopCosmetics();

    // Seat acknowledgements must clear held input before another player frame can
    // interpret a mounted trigger or queued infantry action in its new context.
    if (this.vehicleController) this.syncTouchContext();
  }

  respawnLocal(row) {
    const transition = this.player.respawn(row, { spawnProtected: !!row?.spawnProtected });
    if (transition) {
      this.weapon?.respawn({ mode: this.matchState?.mode, weapon: row?.weapon });
      this.session.restoreGameplayFocus();
    }
    return transition;
  }

  /**
   * The feed HUD's telemetry this frame: the drone's (FpvPilot.telemetry) with
   * the boot static on it, the last frame's marked `lost` through SIGNAL LOST,
   * else null (fpv-feed.js, FpvTransition).
   */
  fpvFeedTelemetry(droneCamera, view) {
    if (droneCamera) {
      const telemetry = this.fpvPilot.telemetry(this.player.physics.pos);
      this._fpvLastTelemetry = telemetry;
      if (telemetry && view?.boot > 0) telemetry.boot = view.boot;
      return telemetry;
    }
    if (view?.lost && this._fpvLastTelemetry) return { ...this._fpvLastTelemetry, boot: 0, lost: true };
    return null;
  }

  isAuthoritativeFireAllowed(grenade = false, options = {}) {
    // The handset is up or coming down after a drone (FpvTransition): the gun is stowed.
    if (this.fpvTransition?.frame.weaponHidden === true && this.fpvPilot?.active !== true) return false;
    // The hands are busy with a hold (plant, defuse, revive, repair): the gun is stowed.
    if (this.interactAnim?.frame.weaponHidden === true) return false;
    // Both hands are on a relic (invasion/extras/relics): it has its own fire.
    if (this.invasion?.handsFull) return false;
    if (this.vehicleController?.active || !this.session.gameplayInputEnabled || !this.player.alive ||
        this.selfRow?.state !== 'alive' || this._wheelCapturedThisFrame || this.weaponWheel.open || this.grenadePouch?.open ||
        (this.player.physics.vault && !options.ignoreVault) || this.player.physics.chute > 0) return false;
    if (this.matchState?.mode === 'ttt') {
      const melee = grenade === 'melee' || (!grenade && this.weapon.def.mode === 'melee');
      return this.matchState.phase === 'live' || (this.matchState.phase === 'prep' && melee);
    }
    if (this.matchState?.mode === 'fun' || this.matchState?.mode === 'training') return true;
    return this.matchState?.phase === 'live';
  }

  isAuthoritativeInteractAllowed() {
    const match = this.matchState;
    const objective = match?.mode === 'snd' && match.phase === 'live';
    const repair = bastionRepairAvailable(match,this.selfRow);
    return !!(this.session.gameplayInputEnabled && this.player.alive &&
      (objective || repair) && this.selfRow?.state === 'alive' && !this.weaponWheel.open);
  }

  isAuthoritativeMovementAllowed() {
    if (!this.session.gameplayInputEnabled || !this.player.alive ||
        this.selfRow?.state !== 'alive') return false;
    return !(this.matchState?.mode === 'snd' && this.matchState.phase === 'prep');
  }

  /** Remaining count of the selected throwable from the authoritative row. */
  selectedGrenadeCount() {
    const counts = this.selfRow?.grenades;
    const index = this.activeGrenadeIndex();
    return Array.isArray(counts) && index >= 0 ? (counts[index] | 0) : 0;
  }

  /** The held (locked) type while a grenade is in hand, else the ready one; -1 when none. */
  activeGrenadeIndex() {
    const input = this.input;
    const held = input.getGrenadeHoldType?.() ?? -1;
    if (held >= 0) return held;
    return input.getReadyGrenade ? input.getReadyGrenade() : input.getGrenadeType();
  }

  /**
   * Before LocalPlayer consumes the release: feed the authoritative counts (auto-advance,
   * latch defence) and turn a claymore let go without a valid wall into a pin back, so no
   * packet the authority would reject is ever sent.
   */
  vetGrenadeRelease() {
    const input = this.input;
    input.setGrenadeCounts?.(this.selfRow?.grenades);
    const pending = input.peekGrenadeThrow?.();
    const type = pending && GRENADE_TYPES[GRENADE_TYPE_IDS[pending.type]];
    // A Recon SPAWN BEACON is laid on the floor like the AT MINE.
    const floorPlaced = type?.groundMine || type?.reconGadget === 'beacon';
    if (!(type?.wallMine || floorPlaced) || !this.player.alive) return;
    const launch = this.player.grenadeLaunchState(pending.charge, type.id);
    if (!launch) input.cancelGrenade(floorPlaced ? 'noGround' : 'noWall');
    // The authority refuses a beacon in an enemy HQ or outside the combat area (same rule).
    else if (this.beaconSpotRestricted(type, launch)) input.cancelGrenade('restricted');
  }

  /** True when `launch` is a Recon SPAWN BEACON spot the authority refuses (shared beaconRestricted). */
  beaconSpotRestricted(type, launch) {
    return type?.reconGadget === 'beacon' && !!launch
      && !!beaconRestricted(launch, this.selfRow?.team, this.mapMeta?.conquest);
  }

  /**
   * Pouch/ready UI events from the input seam: HUD pulse fields, dry clicks, and the
   * pin back on the hands. Build-mode denials stay silent (the keys are simply ignored).
   */
  applyGrenadeUiEvents() {
    const events = this.input.consumeGrenadeUiEvents?.();
    if (!events?.length) return;
    const feedback = this._grenadeFeedback;
    for (const event of events) {
      if (event.kind === 'denied') {
        if (event.reason === 'build') continue;
        feedback.denied++;
        sfx.grenadeEmpty();
      } else if (event.kind === 'advanced') {
        feedback.advanced++;
        feedback.readiedAt = performance.now();
      } else if (event.kind === 'readied') {
        feedback.readiedAt = performance.now();
      } else if (event.kind === 'cancel') {
        if (!this.player.alive) { this.rig?.cancelGrenade(); continue; }
        feedback.pinBackAt = performance.now();
        feedback.pinBackReason = event.reason ?? null; // 'noWall' reads NO WALL, not PIN BACK
        this.rig?.cancelGrenade({ reseat: true });
      }
    }
  }

  /** Fuse ticks while a timed fuse cooks: every 500 ms, every 250 ms in the last 800 ms. */
  tickGrenadeFuse(cooking, cookMs, cookLeftMs) {
    if (!cooking) {
      this._grenadeNextTickMs = 0;
      return;
    }
    if (cookMs < this._grenadeNextTickMs) return;
    const urgent = cookLeftMs < 800;
    sfx.grenadeFuseTick(urgent ? 2 : 1);
    this._grenadeNextTickMs = Math.max(this._grenadeNextTickMs, cookMs) + (urgent ? 250 : 500);
  }

  /**
   * Local grenade presentation: pin click and wind-up while G is held, a live flight
   * preview from the shared integrator per grenade type, cook feedback for timed fuses
   * (a fuse held to the end forces the release so authority detonates it in hand), and an
   * immediate predicted projectile on release that the authority event later adopts.
   */
  presentGrenadeHandling(now) {
    const input = this.player.input;
    const typeIndex = Math.max(0, this.activeGrenadeIndex());
    const type = GRENADE_TYPES[GRENADE_TYPE_IDS[typeIndex]];
    const canThrow = this.player.alive && this.selectedGrenadeCount() > 0
      && this.isAuthoritativeFireAllowed(true);
    const charging = !!input.isGrenadeCharging?.() && canThrow;
    // Power is the type's remembered step; the cook runs from the pin pull, not the key-down.
    const power = charging ? (input.getGrenadePower?.() ?? input.getGrenadeCharge(now)) : 0;
    const heldMs = charging ? input.getGrenadeHoldMs(now) : 0;
    const cookMs = charging && type.cook ? (input.getGrenadeCookMs?.(now) ?? heldMs) : 0;
    this._grenadeCharging = charging;
    this._grenadeCook01 = charging && type.cook ? Math.min(1, cookMs / type.fuseMs) : 0;
    this._grenadeCookLeftMs = charging && type.cook ? Math.max(0, type.fuseMs - cookMs) : 0;
    this.tickGrenadeFuse(charging && cookMs > 0, cookMs, this._grenadeCookLeftMs);
    if (charging && type.cook && cookMs >= type.fuseMs) input.forceGrenadeRelease(now);
    this.applyGrenadeUiEvents();
    if (!canThrow && !this.player.alive) this.rig?.cancelGrenade();
    else this.rig?.grenadeCharge(power, typeIndex, heldMs, charging);
    const launchPreview = charging ? this.player.grenadeLaunchState(power, type.id) : null;
    // A beacon spot the authority would refuse shows no ghost, like a missing floor.
    const preview = this.beaconSpotRestricted(type, launchPreview) ? null : launchPreview;
    // Placed mines (wall claymore, AT MINE) show a ghost only where they would land.
    this._claymorePlacementValid = (type.wallMine || type.groundMine || type.reconGadget === 'beacon') && !!preview;
    const mineProfile = claymoreProfile(this.selfRow?.chaosUpgrades?.limpet || 0);
    const level = chaosLevel(this.selfRow, type.id);
    this.effects?.projectilePreview(preview ? { ...preview,
      ...(type.wallMine ? mineProfile : {}),
      fuseMs: grenadeThrowFuseMs(type, cookMs),
      effectRadius: grenadeEffectRadius(type.id, level),
      chaosLevel: level,
    } : null);

    const thrown = this.player.consumeLocalGrenadeThrow();
    if (!thrown || !canThrow) return;
    const thrownType = GRENADE_TYPES[GRENADE_TYPE_IDS[thrown.type]] || type;
    if (thrownType.cook && thrown.cookMs >= thrownType.fuseMs) {
      // Cooked to the end: authority detonates it in the hand; nothing flies.
      this.rig?.cancelGrenade();
      return;
    }
    const launch = this.player.grenadeLaunchState(thrown.charge, thrownType.id, thrown.grenadeAim);
    if (!launch) {
      this.rig?.cancelGrenade();
      return;
    }
    // The beacon is no projectile: the authority lays it and match.conquest.recon draws it.
    if (thrownType.reconGadget === 'beacon') {
      this.rig?.grenadeThrow(thrown.charge, thrown.type);
      return;
    }
    this.effects?.projectileLaunch({
      type: thrownType.id,
      ...(thrownType.wallMine ? { n: launch.n, ...mineProfile } : {}),
      o: [launch.x, launch.y, launch.z],
      v: [launch.vx, launch.vy, launch.vz],
      fuse: grenadeThrowFuseMs(thrownType, thrown.cookMs),
    }, { local: true });
    // Sound comes from the hands' cues: 'clamp' for a mounted claymore, 'throw' otherwise.
    this.rig?.grenadeThrow(thrown.charge, thrown.type);
  }

  /**
   * Contextual touch buttons: only actions that can do something right now are shown.
   * Cheap on unchanged frames because TouchControls diffs the visibility set.
   */
  syncTouchContext() {
    const alive = this.player.alive && this.selfRow?.state === 'alive';
    const def = this.weapon?.def;
    const ammo = this.weapon && def ? this.weapon.ammoOf(def.id) : null;
    const owned = this.selfRow?.owned;
    const ctx = this._touchContext;
    ctx.alive = alive;
    ctx.vehicleSeated = alive && !!this.vehicleController?.active;
    ctx.vehicleType = ctx.vehicleSeated ? this.vehicleController.vehicle.type : null;
    ctx.vehicleId = ctx.vehicleSeated ? this.vehicleController.vehicle.id : null;
    ctx.vehicleSeatId = ctx.vehicleSeated ? this.vehicleController.seatId : null;
    ctx.vehicleRole = ctx.vehicleSeated ? this.vehicleController.role : null;
    ctx.vehicleCanDrive = ctx.vehicleSeated && this.vehicleController.isDriver;
    ctx.vehicleCanFire = ctx.vehicleSeated && this.vehicleController.canFire;
    ctx.vehiclePersonalWeapons = ctx.vehicleSeated && this.vehicleController.seat?.personalWeapons === true;
    // Conquest parachute: the JUMP button reads CHUTE (open) or CUT while it would toggle one.
    ctx.chute = alive && !ctx.vehicleSeated ? this.player.physics.chutePrompt?.() ?? null : null;
    // Build mode keeps the fire chip: it places the blueprint instead of shooting.
    // Any seat with mounts (seatWeaponList) or a personal-weapon passenger seat can fire.
    // A relic in both hands (Invasion): no reload, medkit or melee; `aimTaps` while AIM is a blow, not a stance.
    ctx.handsFull = alive && !!this.invasion?.handsFull;
    ctx.aimTaps = ctx.handsFull && this.invasion.aimTaps;
    ctx.canFire = ctx.vehicleSeated
      ? this.session.gameplayInputEnabled && this.vehicleController.canFire
      : this.isAuthoritativeFireAllowed() || !!this.build?.active || ctx.handsFull;
    // The reload chip is also ROTATE in build mode and, for the reserve-less RIPTIDE, RETURN
    // while a thrown disc can still be turned (out leg); both show without a magazine to reload.
    ctx.buildMode = alive && !!this.build?.active;
    ctx.discReturn = alive && !!def?.glaive && this.effects?.glaiveHudState?.().outLeg > 0;
    ctx.canReload = ctx.buildMode || ctx.discReturn || !!(ammo && def && ammo.mag < def.magSize && ammo.reserve > 0
      && !this.weapon.isReloading);
    ctx.canInteract = this.isAuthoritativeInteractAllowed();
    ctx.weaponCount = Array.isArray(owned) ? owned.length + (this.matchState?.mode === 'ttt' ? 1 : 0) : WEAPON_IDS.length;
    ctx.canBuy = this.session.canOpenBuyMenu();
    ctx.canBuild = !!this.build?.available();
    ctx.canMedkit = this.player.medkit.active || (this.player.medkit.remaining >= 1 && this.player.hp < 100);
    ctx.wheelOpen = this.weaponWheel.open;
    // Grenade + pouch buttons: authoritative counts, the ready face and the held power stop.
    const counts = Array.isArray(this.selfRow?.grenades) ? this.selfRow.grenades : null;
    // A held grenade rides out a vault (the throw only waits, as on keyboard and pad), so
    // the button must not hide and pin it back mid-mantle.
    const holding = !!this.input.isGrenadeCharging?.();
    ctx.canThrow = alive && !this.build?.active
      && this.isAuthoritativeFireAllowed(true, { ignoreVault: holding });
    ctx.grenadeTotal = counts ? counts.reduce((sum, count) => sum + Math.max(0, count | 0), 0) : 0;
    ctx.grenadeCounts = counts;
    ctx.grenadeReady = this.activeGrenadeIndex();
    ctx.grenadePowerIndex = this.input.getGrenadePowerIndex?.();
    ctx.pouchOpen = this.grenadePouch.open;
    // The tapped-open scoreboard is modal (only pause stays) and gives way to any other screen.
    if (this.hud.touchScoreboardOpen && (this.hud.settingsOpen || this.hud.isBuyMenuOpen?.() || this.matchState?.phase === 'post')) {
      this.hud.closeTouchScoreboard();
    }
    ctx.scoreboardOpen = !!this.hud.touchScoreboardOpen;
    // Conquest MAP, SPOT, DEPLOY, SEAT and FLARES/SMOKE buttons. ctx persists, so the
    // fallback lists every key: a missing one would keep a stale value.
    Object.assign(ctx, this.conquestHud ? this.conquestHud.touchContextFields() : { conquest: false, deployOpen: false, deployValid: true,
      deployLabel: 'DEPLOY', vehicleSeatCount: 0, vehicleCountermeasure: null, vehicleCountermeasureReady: false, vehicleViewCount: 0, vehicleViewLabel: '',
      canMortar: false, mortarLabel: 'MORTAR' });
    ctx.pings = !!this.teamPings;
    this.input.setTouchContext(ctx);
    const seatKey = ctx.vehicleSeated ? `${ctx.vehicleId}:${ctx.vehicleSeatId}` : '';
    if (seatKey !== this._inputVehicleSeatKey) {
      this._inputVehicleSeatKey = seatKey;
      this._vehicleControlSample = null;
      this._vehicleSendAt = 0;
      this._seatReloadQueued = false;
      this._seatCancelChargeQueued = false;
      // Reuse the local input gate to discard unsent fire/grenade/ADS latches.
      // Restoring the current permission immediately accepts genuinely new input.
      this.player.setGameplayInputEnabled(false);
      this.weapon?.clearIntents();
      this.player.setGameplayInputEnabled(this.session.gameplayInputEnabled && alive);
    }
  }

  /**
   * Aim assist for pad and touch only: a gentle look slowdown while the reticle sits
   * within a few degrees of a visible living enemy. Mouse look is never touched.
   */
  syncAimAssist(now) {
    if (!this.input.aimAssistEligible(now)) {
      this.input.setAimAssist(0);
      return;
    }
    this.input.setAimAssist(aimAssistStrength({
      players: this.playersCache,
      units: this.invasion?.aimTargets(),
      self: this.selfRow,
      mode: this.matchState?.mode,
      eye: this.camera.position,
      forward: fwdFromAngles(this.player.shotYaw, this.player.shotPitch),
      isVisible: (point) => !this.smokeObscures(this.camera.position, { x: point[0], y: point[1], z: point[2] })
        && this.rt.isWorldPointVisible(this._world, this.camera, point, 0.6),
    }));
  }

  /**
   * Invasion: builds its client, machines and materials while the match loads, so that the shader warm-up covers them.
   * Its lamps change the scene's light count, which is part of every lit program's key. syncInvasion() takes it over.
   */
  async prepareInvasion(module, yieldControl, isActive) {
    let client = null;
    try {
      client = (await module).createInvasionClient(this);
      await client.prepare(yieldControl, isActive);
    } catch (error) {
      console.error('[invasion] client failed to prepare', error);
      client?.dispose();
      return;
    }
    if (isActive()) this._invasionReady = client;
    else client.dispose();
  }

  /** Invasion (co-op PvE): its client starts with the first snapshot that carries the mode's state. */
  syncInvasion(snapshot) {
    if (!this.matchState?.conquest?.invasion) {
      if (this.matchState) {
        this.invasion?.dispose();
        this.invasion = this._invasionLoad = null;
      }
      return;
    }
    if (!this._invasionLoad) {
      const load = this._invasionLoad = { snapshot: null, held: [] };
      const ready = this._invasionReady;
      this._invasionReady = null;
      Promise.resolve(ready ?? import('./invasion/index.js')).then((loaded) => {
        if (this._invasionLoad !== load || !this.worldview) { ready?.dispose(); return; }
        this.invasion = ready ?? loaded.createInvasionClient(this);
        this.invasion.ingest(load.snapshot);
        // Of the effects held while loading, match beats and pickup state still count; shots and blasts are stale.
        const lasting = new Set(['wave', 'line', 'breach', 'core', 'core_take', 'core_gone', 'cores']);
        for (const event of load.held) {
          const list = Array.isArray(event.list) ? event.list.filter((entry) => lasting.has(entry?.[0])) : [];
          if (list.length) this.invasion.handleEvent({ ...event, list });
        }
        load.snapshot = load.held = null;
      }).catch((error) => {
        load.held = null;
        console.error('[invasion] client failed to load', error);
      });
    }
    if (this.invasion) this.invasion.ingest(snapshot);
    else this._invasionLoad.snapshot = snapshot;
  }

  /** Settings copy reacts to the live device (pad appears, trackpad detected). */
  syncDeviceInfo(now) {
    const info = this.input.deviceInfo(now);
    const key = `${info.touch}|${info.pointerKind}|${info.trackpadDetected}|${info.padActive}`;
    if (key === this._deviceKey) return;
    this._deviceKey = key;
    this.hud.setDeviceInfo(info);
  }

  /** Presented feet positions of every living non-teammate an `ownerId` disc may seek. */
  /**
   * RX-8 launcher sight: the rangefinder distance under the aim point and the
   * rocket's estimated impact, re-sampled at 10 Hz (ROCKET_SIGHT.sampleMs) while
   * the scope is up. The world cast is pickSolidRay, so water never reads as range.
   */
  sampleLauncherSight(now, seated = false) {
    const active = this.weapon?.def?.projectile === 'rocket' && !!this.weapon?.scopeActive
      && this.player?.alive && !seated && !!this.worldview;
    if (!active && !this._launcherRangefinder) return null;
    const finder = this._launcherRangefinder ||= new this.rt.LauncherRangefinder();
    const sample = finder.sample(now, active, () => {
      const bodies = [];
      for (const row of this._presentedPlayers?.values() || []) {
        if (String(row.id) === String(this.myId) || row.state !== 'alive' || row.vehicleId != null) continue;
        bodies.push(row);
      }
      return {
        origin: this.camera.position,
        dir: fwdFromAngles(this.player.shotYaw, this.player.shotPitch),
        pickSolid: (origin, direction, distance) => this.worldview.pickSolidRay(origin, direction, distance),
        hulls: this.net?.latestSnapshots?.at(-1)?.vehicles || [],
        bodies,
        ignoreVehicleId: this.selfRow?.vehicleId ?? null,
      };
    });
    if (!sample) return null;
    return { ...sample, screen: sample.impact ? this.rt.projectWorldFraction(this.camera, sample.impact.point) : null };
  }

  glaiveSeekBodies(ownerId) {
    const bodies = this._glaiveSeekBodies ||= [];
    bodies.length = 0;
    const players = this._presentedPlayers;
    const team = ownerId === this.myId ? this.selfRow?.team : players?.get(ownerId)?.team;
    for (const row of players?.values() || []) {
      if (row.id === ownerId || row.state !== 'alive' || (team != null && row.team === team)) continue;
      bodies.push(row);
    }
    if (ownerId !== this.myId && this.player && this.selfRow?.state === 'alive'
      && (team == null || this.selfRow.team !== team)) bodies.push(this.player.pos);
    return bodies;
  }

  smokeObscures(from, to) {
    return smokeBlocksSight(this.smokeFields, [from.x, from.y, from.z], [to.x, to.y, to.z],
      (this.serverNow || 0) + Math.max(0, nowMs() - (this.smokeObservedAt || nowMs())));
  }

  weaponFrameContext() {
    const position = this.camera.position;
    const lockProgress = this.titanfall ? this.titanfall.lockProgress() : decodeConquestPlayer(this.selfRow)?.lockProgress ?? 0;
    return {
      nextInputSeq: this.net?.nextInputSeq,
      allowFire: this.isAuthoritativeFireAllowed(),
      allowMelee: this.isAuthoritativeFireAllowed('melee'),
      grenadeHandling: this.player.grenadeHandling || this.player.medkit.active,
      alive: this.player.alive,
      crouching: this.player.crouchBool,
      speedXZ: this.player.speedXZ,
      panic: this.player.panic,
      exhaustion: this.player.exhaustion,
      pain: this.player.pain,
      yaw: this.player.shotYaw,
      pitch: this.player.shotPitch,
      cameraX: position.x,
      cameraY: position.y,
      cameraZ: position.z,
      generation: this._loopGeneration,
      // AX-9 STINGER: the server only releases on a complete lock (cq[5] = 100).
      lockReady: lockProgress >= 1,
      lockProgress,
    };
  }

  loop(generation, frameAt = performance.now()) {
    if (!this.running || generation !== this._loopGeneration) return;
    this._rafId = requestAnimationFrame(at => { this._rafId = 0; this.loop(generation, at); });
    const cpuStart = performance.now();
    this.consumeReceivedTicks();
    if (!this.running) return;
    const renderFrame = this.frameRate.begin(frameAt, document.hidden);
    if (renderFrame) this.adaptPerformance(frameAt);
    const frameDt = Math.min(0.25, this.clock.getDelta());
    const dt = Math.min(0.05, frameDt);
    const now = nowMs();
    this._wheelCapturedThisFrame = false;
    this.session.syncGameplayInput();
    this.syncTouchContext();
    this.input.poll(now, dt);
    // Drain spectator motion before LocalPlayer consumes and discards dead-player look.
    const spectatorLook = this.spectator?.active ? this.input.consumeDelta() : null;
    // A quick wheel selection can open and finish inside sync(). It still
    // owns this frame. Clearing a held trigger must cancel a charge, even
    // when the overlay is already gone by prediction and packet sampling.
    const wheelWasActive = this.input.wheelActive;
    this._wheelCapturedThisFrame = wheelWasActive;
    if (wheelWasActive || !this.session.gameplayInputEnabled || this.input.uiCaptured) this.vehicleController?.cancelInteraction();
    this.weaponWheel.sync();
    this.grenadePouch.sync();
    this.vetGrenadeRelease();
    if (this.input.scoreboardHeld !== this._padScoreboard) {
      this._padScoreboard = this.input.scoreboardHeld;
      this.hud.setScoreboard(this._padScoreboard);
    }
    if (!this.session.gameplayInputEnabled) this.vehicleController?.consumeAction();
    // Pad Conquest controls: D-pad left taps enter or leave like T; the HUD maps
    // seats, countermeasures, spot, full map and the deploy screen.
    const pad = wheelWasActive ? null : this.input.padButtons;
    this.vehicleController?.padInteract(pad ? { held: !!pad.held.interact, pressed: !!pad.pressed.interact } : null,
      this.session.gameplayInputEnabled);
    this.conquestHud?.padInput({ pressed: pad?.pressed, held: pad?.held, blocked: !!this.hud.settingsOpen,
      scoped: this.vehicleController?.active !== true && !!this.weapon?.scopeActive });
    this.teamPings?.padInput({ pressed: pad?.pressed, held: pad?.held, blocked: !!this.hud.settingsOpen || this.session.canOpenBuyMenu() });
    const seated = this.vehicleController?.active === true;
    // Flying the FPV drone: the body stands still on the server, the keys and the look fly the drone.
    const piloting = !seated && this.fpvPilot?.active === true;
    // Both branches bypass the normal infantry fire transition.
    if (seated || piloting) this.weapon.cancelCharge();
    // The handset raise, the boot static, SIGNAL LOST and the lowering (presentation only): the drone takes
    // the keys at once, the camera moves into it after the raise and holds its last frame through SIGNAL LOST.
    const fpvView = this.fpvTransition?.update(now, { active: piloting, alive: this.player.alive && !seated,
      reducedMotion: displaySettings().reducedMotion }) ?? null;
    const droneCamera = piloting && (!fpvView || fpvView.camera === 'drone');
    const frozenCamera = !seated && fpvView?.camera === 'frozen' && this._fpvFrozen?.ok === true;
    let invasionCamera = false;
    const handsetUp = !!fpvView && fpvView.camera === 'body' && fpvView.handset > 0;
    // The own hold from the authoritative row; a released Interact key drops the hands at once.
    const interactView = this.interactAnim?.update(now, { interaction: this.rt.rowInteraction(this.selfRow),
      // Keyboard, pad and touch Interact, or a press held on the Conquest prompt itself.
      held: !!this.player?.keys?.interact || !!pad?.held.interact || this.conquestHud?.interact?.pressedAt != null,
      alive: this.player.alive && !seated && !piloting,
      crouched: !!this.player.crouchBool || (this.player.physics.proneT || 0) > 0.2,
      reducedMotion: displaySettings().reducedMotion }) ?? null;
    if (document.body.dataset.fpvHandset !== String(handsetUp)) document.body.dataset.fpvHandset = String(handsetUp);
    if (this._battlefieldFog && this.worldview?.scene.fog) {
      const row = this.vehicleController?.vehicle;
      const flying = seated && ['helicopter', 'gunship', 'transport', 'plane'].includes(row?.type) && row?.grounded === false;
      const density = (flying ? this.worldview.renderDistanceProfile.fogAirDensity : this._conquestGroundFogDensity)
        * (this.weatherView?.fogScale(flying) ?? 1);
      this.worldview.scene.fog.density += (density - this.worldview.scene.fog.density) * (1 - Math.exp(-Math.max(0, dt) * 2));
    }
    if (seated) {
      this.input.cancelGrenade?.('vehicle');
      const seatKeys = this.session.gameplayInputEnabled ? this.input.getKeys() : {};
      // Passengers with personal weapons reload their infantry gun: latch the one-shot R
      // press until the next 20 Hz send, where the server sees it as a reload edge.
      if (seatKeys.reload && this.vehicleController.seat?.personalWeapons) this._seatReloadQueued = true;
      // Passenger controls bypass LocalPlayer. Keep short wheel/menu interruptions
      // until the server gets a packet, even if a send fails or fire is pressed again.
      if (this.vehicleController.seat?.personalWeapons && this.weapon.def.id === 'quarry' &&
          (!this.session.gameplayInputEnabled || wheelWasActive || this.weaponWheel.open || this.grenadePouch?.open)) {
        this._seatCancelChargeQueued = true;
      }
      this.vehicleController.setFlightOptions?.(this.input.flightOptions?.(now));
      const liveInput = this.session.gameplayInputEnabled && this.matchState?.phase === 'live';
      const launcher = this.vehicleController.launcher;
      const tapped = this.input.consumeFireTap?.();
      const fire = launcher
        ? this.vehicleController.launcherTrigger(!!tapped, this.input.wantFireHeld, liveInput, this.conquestHud?.mortarSight?.canWatchCluster)
        : liveInput && this.input.wantFireHeld;
      const controls = this.vehicleController.controls(seatKeys, this.input.consumeDelta(), fire, frameDt);
      const row = this.vehicleController.vehicle;
      Object.assign(this.player.pos, { x: row.x, y: row.y, z: row.z });
      Object.assign(this.player.physics.vel, { x: 0, y: 0, z: 0 });
      this.player.view.yaw = controls.yaw; this.player.view.pitch = controls.pitch;
      // Keep short steering and braking taps between 20 Hz sends. Average
      // only this seat's inputs and discard pending movement on a menu.
      const drivingTank = this.vehicleController.type === 'tank';
      const axes = drivingTank ? ['vehicleThrottle', 'vehicleSteer', 'vehicleBrake']
        : ['vehiclePitchControl', 'vehicleRollControl', 'vehicleYawControl'];
      if ((!drivingTank || this.session.gameplayInputEnabled) && axes.some(field => Object.hasOwn(controls, field))) {
        if (!this._vehicleControlSample || this._vehicleControlSample.id !== row.id || this._vehicleControlSample.seatId !== this.vehicleController.seatId) {
          this._vehicleControlSample = { id: row.id, seatId: this.vehicleController.seatId, duration: 0, totals: [0, 0, 0] };
        }
        const sample = this._vehicleControlSample;
        sample.duration += dt;
        axes.forEach((field, i) => { sample.totals[i] += (Number.isFinite(controls[field]) ? controls[field] : 0) * dt; });
      } else this._vehicleControlSample = null;
      const aircraftPilot = this.vehicleController.isDriver && ['helicopter', 'gunship', 'transport', 'plane'].includes(this.vehicleController.type);
      const sendIntervalMs = aircraftPilot ? 15 : 50;
      if (now >= (this._vehicleSendAt || 0)) {
        this._vehicleSendAt = now + sendIntervalMs;
        const sampled = { ...controls };
        if (this._vehicleControlSample?.duration > 0) {
          const sample = this._vehicleControlSample;
          // Only the axes this seat sends: a mouse-aim pilot omits some on purpose.
          axes.forEach((field, i) => { if (Object.hasOwn(sampled, field)) sampled[field] = sample.totals[i] / sample.duration; });
          sample.duration = 0; sample.totals.fill(0);
        }
        const vehicleAction = this.session.gameplayInputEnabled ? this.vehicleController.consumeAction() : null;
        if (vehicleAction?.type === 'exit') { sampled.wantFire = false; this._vehicleControlSample = null; }
        if (launcher && vehicleAction) sampled.wantFire = false;
        if (this._seatCancelChargeQueued && this.weapon.def.id === 'quarry') {
          sampled.wantFire = false;
          sampled.cancelCharge = true;
        }
        const sent = this.net?.sendInput({ ...sampled, keys: {}, weapon: this.weapon.slot, vehicleAction,
          reload: this._seatReloadQueued === true, ...(this.titanfall ? { titanHold: this.titanfall.titanHold() } : {}),
          vehicleControlId: row.id, vehicleControlSeatId: this.vehicleController.seatId });
        if (sent) this._seatCancelChargeQueued = false;
        if (launcher && (sent || vehicleAction)) this.vehicleController.clearLauncherTap();
        this._seatReloadQueued = false;
      }
      // Drain infantry one-shot actions so leaving a seat cannot replay them.
      for (const method of ['consumeQuickMelee', 'consumeMedkit',
        'consumeWeaponSwitch', 'consumeWeaponSlot', 'consumeLastWeaponRequest', 'consumeGrenadeThrow']) this.input[method]?.();
    } else if (piloting) {
      this._vehicleControlSample = null;
      this.input.cancelGrenade?.('vehicle');
      const enabled = this.session.gameplayInputEnabled;
      const controls = this.fpvPilot.controls(enabled ? this.input.getKeys() : {}, this.input.consumeDelta(),
        enabled && this.input.wantFireHeld && this.matchState?.phase === 'live');
      Object.assign(this.player.physics.vel, { x: 0, y: 0, z: 0 });
      // A click shorter than the send interval still reaches the server as a trigger edge.
      this._fpvFireLatch = this._fpvFireLatch || controls.wantFire;
      if (now >= (this._vehicleSendAt || 0)) {
        this._vehicleSendAt = now + 50;
        this.net?.sendInput({ ...controls, wantFire: this._fpvFireLatch || controls.wantFire, weapon: this.weapon.slot });
        this._fpvFireLatch = false;
      }
      // Slot key 3 again cuts the link (the drone drops and fires a second later).
      if (enabled && this.input.consumeWeaponSlot?.() === 2) this.requestDeployable();
      for (const method of ['consumeQuickMelee', 'consumeMedkit', 'consumeFireTap',
        'consumeWeaponSwitch', 'consumeWeaponSlot', 'consumeLastWeaponRequest', 'consumeGrenadeThrow']) this.input[method]?.();
    } else {
      this._vehicleControlSample = null;
      this.player.update(dt, now, {
      weapon: this.weapon,
      movementAllowed: () => this.isAuthoritativeMovementAllowed(),
      fireAllowed: () => this.isAuthoritativeFireAllowed(),
      meleeAllowed: () => this.isAuthoritativeFireAllowed('melee'),
      grenadeAllowed: () => this.isAuthoritativeFireAllowed(true),
      weaponHandlingAllowed: () => !(this.rig?.grenadeActive ||
        (this.input.isGrenadeCharging() && this.selectedGrenadeCount() > 0)),
      interactAllowed: () => this.isAuthoritativeInteractAllowed(),
      toggleBuyMenu: () => {
        this.session.toggleBuyMenuFromInput();
        return this.hud.isBuyMenuOpen();
      },
      onWeaponIntents: (intents, at) => this.weapon.applyIntents(this.conquestGadgetDigit(intents), at, {
        allowFire: this.isAuthoritativeFireAllowed(),
        allowMelee: this.isAuthoritativeFireAllowed('melee'),
        alive: this.player.alive,
        mode: this.matchState?.mode,
        owned: this.selfRow?.owned,
      }),
      beforeSend: (_frame, at) => {
        this.weapon.tickReload(at);
        try {
          return this.weapon.tryFire(at, this.weaponFrameContext());
        } catch (error) {
          this.phaseError('tryFire', error);
          return false;
        }
      },
      sendInput: (input) => this.net?.sendInput({ ...input,
        vehicleAction: this.session.gameplayInputEnabled ? this.vehicleController?.consumeAction() : null }) || false,
      getNetworkWeaponState: () => ({
        slot: this.weapon.slot,
        // reloadIntent also carries a pending RIPTIDE return (R) until the server acks it.
        reloading: this.weapon.reloadIntent,
        reloadId: this.weapon.reloadId,
      }),
      });
    }
    // No sights under a canopy either: the hands are on the risers.
    this.weapon.settleFrame(dt, { vaulting: !!this.player.physics.vault || this.player.physics.chute > 0 });
    const groundContact = this.player.groundContact;
    if (seated || piloting || frozenCamera || this.spectator?.active) groundContact.reset();
    if (!seated) this.presentGrenadeHandling(now);
    const def = this.weapon.def;
    // Scope zoom steps (Z / R3) only while looking through the optic.
    const zoomSteps = this.input.consumeZoomStep();
    if (zoomSteps && this.weapon.scopeActive) {
      for (let i = 0; i < Math.abs(zoomSteps); i++) this.player.cycleScopeZoom(def);
    }
    // Death intro: the camera flies with the severed head before killcam/spectator take over.
    const deathMs = !this.player.alive && this._deathAt !== null ? now - this._deathAt : null;
    const dying = deathMs !== null && deathMs < this.rt.DEATH_HEAD.introMs;
    this.player.deathCamMotion = displaySettings().reducedMotion ? 0.15 : 1;
    // A death that ends the match goes straight to the result screen, never fading it to black.
    this.deathFade?.set(deathMs === null || this.matchState?.phase === 'post' ? 0 : this.rt.deathFadeOpacity(deathMs), dying);
    this.cameraShake?.setReducedMotion(displaySettings().reducedMotion);
    // The vehicle camera applies the shake bus itself; the infantry camera applies it below.
    // Seated, the hulls are presented first so the camera rides this frame's
    // pose (a cockpit eye a frame behind a 100 m/s jet would sit metres back).
    if (!seated && !droneCamera) this.vehicleView?.setLocalView(null);
    if (droneCamera) {
      // The drone's own frame would fill the lens: it hides like a mount sight's hull.
      this.vehicleView?.setLocalView({ id: this.fpvPilot.vehicleId, seatId: 'fpv', sight: true });
      try { this.vehicleView?.update(dt, this.camera); } catch (error) { this.phaseError('fx/rig', error); }
      if (this.fpvPilot.updateCamera(this.camera, this.vehicleView?.presentedRow(this.fpvPilot.vehicleId)) && this._fpvFrozen) {
        // The last drone frame: SIGNAL LOST holds the camera here.
        this._fpvFrozen.position.copy(this.camera.position); this._fpvFrozen.quaternion.copy(this.camera.quaternion);
        this._fpvFrozen.fov = this.camera.fov; this._fpvFrozen.ok = true;
      }
    } else if (frozenCamera) {
      this.camera.position.copy(this._fpvFrozen.position); this.camera.quaternion.copy(this._fpvFrozen.quaternion);
      if (this.camera.fov !== this._fpvFrozen.fov) { this.camera.fov = this._fpvFrozen.fov; this.camera.updateProjectionMatrix(); }
    } else if (seated) {
      const sight = this.vehicleController.sightActive === true;
      const fp = sight || this.vehicleController.view?.firstPerson === true;
      this.vehicleView?.setLocalView(fp ? { id: this.vehicleController.vehicle?.id, seatId: this.vehicleController.seatId, sight,
        stick: this.vehicleController.mouseFlight ? this.vehicleController.stick : null } : null);
      // Same failure phase as the unseated update in the fx/rig block below.
      try { this.vehicleView?.update(dt, this.camera); } catch (error) { this.phaseError('fx/rig', error); }
      this.vehicleController.updateCamera(dt, this.vehicleView?.presentedRow(this.vehicleController.vehicle?.id));
    } else if (this.spectator?.active && !dying) {
      if (this.camera.fov !== this.session.baseFov) {
        this.camera.fov = this.session.baseFov;
        this.camera.updateProjectionMatrix();
      }
    } else {
      this.player.updateCamera(dt, this.camera, def, this.weapon.adsT, this.session.baseFov, this.weapon.scopeActive, displaySettings().reducedMotion);
      // The boot now has this frame's pose, including forward stride and strafe.
      if (groundContact.water) sfx.waterMovement(groundContact.water);
      if (groundContact.landing || groundContact.stepVolume) {
        const body = this.player.physics;
        const surface = footstepSurfaceAt(getBlock, body.pos, this.player.plantedBootPosition());
        if (groundContact.landing) sfx.landing(groundContact.landing, { body, surface });
        else sfx.footstep(groundContact.stepVolume * 0.3, { body, surface, side: groundContact.side });
      }
      // A kneel for the hold (InteractAnim): presentation only, the body stays where the server has it.
      if (interactView?.dip > 0) this.camera.position.y -= interactView.dip;
      const blastShake = this.effects.currentShakeXY;
      this.camera.rotation.x += blastShake.y * (displaySettings().reducedMotion ? 0.15 : 1);
      this.camera.rotation.y += blastShake.x * (displaySettings().reducedMotion ? 0.15 : 1);
      // An Invasion extra may look through another eye (GRAND BERTHA's fire control).
      invasionCamera = this.invasion?.overrideCamera(this.camera, frameDt) === true;
      this.cameraShake?.apply(this.camera, dt);
    }
    // Markers and reticles follow the camera every frame; snapshots only ingest.
    this.conquestHud?.refresh({ camera: this.camera, nowMs: (this.serverNow || 0) + Math.max(0, now - (this.smokeObservedAt || now)),
      interactDown: !!this.player?.keys?.interact, chute: this.player?.alive ? this.player.physics.chutePrompt?.() ?? null : null,
      fpv: this.fpvFeedTelemetry(droneCamera, fpvView) });
    this.conquestTips?.update({ camera: this.camera, hidden: !!this.killcam?.active });
    this.teamPings?.update({ camera: this.camera, alive: this.player.alive && this.selfRow?.state === 'alive', touch: this.input.usesTouchControls(),
      hidden: !!this.killcam?.active || this.matchState?.phase === 'post' });
    this.titanfall?.frame(dt, { camera: this.camera, nowMs: (this.serverNow || 0) + Math.max(0, now - (this.smokeObservedAt || now)) });
    try {
      // Body velocity in the camera frame: +x strafing right, +z backing up. The rig uses
      // it for a lagged lateral lean so the carried gun swings against direction changes.
      const vel = this.player.physics.vel;
      const yaw = this.player.view.yaw;
      const lateralSpeed = vel.x * Math.cos(yaw) - vel.z * Math.sin(yaw);
      const forwardSpeed = -(vel.x * Math.sin(yaw) + vel.z * Math.cos(yaw));
      this.rig.update(frameDt, {
        mapId: this.mapMeta?.id,
        medkitActive: this.player.alive && this.player.medkit.active,
        medkitProgress: this.player.medkit.progress,
        speed: this.player.speedXZ,
        groundContact,
        lateralSpeed,
        forwardSpeed,
        grounded: this.player.physics.grounded,
        swimming: !!this.player.physics.swimming,
        vaulting: !!this.player.physics.vault,
        // Under a Conquest canopy or on the ejection seat the gun is stowed (no fire).
        stowed: this.player.physics.chute > 0 || !!this.invasion?.handsFull,
        vaultProgress: this.player.physics.vault ? this.player.physics.vault.elapsed / VAULT_SECONDS : 0,
        verticalVelocity: this.player.physics.vel.y,
        isSprinting: !this.player.wantAds && this.player.keys.sprint && this.player.speedXZ > 4.6,
        crouch: this.player.crouchBool,
        proneT: this.player.physics.proneT,
        panic: this.player.panic,
        exhaustion: this.player.exhaustion,
        pain: this.player.pain,
        aimSwayScale: this.player.aimMotion?.rigMotionScale,
        reducedMotion: displaySettings().reducedMotion,
        weaponAim: this.player.weaponAim,
        weaponDef: this.weapon.def,
        weaponLoadout: this.weapon.weaponLoadout,
        shotYaw: this.player.shotYaw,
        shotPitch: this.player.shotPitch,
        viewRoll: this.player.leanViewRoll,
        fpvHandset: fpvView ? { level: fpvView.handset, weaponHidden: fpvView.weaponHidden,
          screen: fpvView.phase === 'lower' ? 'lost' : 'static', reducedMotion: displaySettings().reducedMotion } : null,
        interact: interactView,
        nowMs: now,
      });
      this.weapon.syncRigAds();
      const flameDirection = fwdFromAngles(this.player.shotYaw, this.player.shotPitch);
      this.effects.flames?.setLocalStream(this.weapon.flameFiring,
        [flameDirection.x, flameDirection.y, flameDirection.z],
        [this.camera.position.x, this.camera.position.y, this.camera.position.z]);
      this.effects.update(dt, frameDt);
      if (!seated && !droneCamera) this.vehicleView?.update(dt, this.camera);
      this.vehicleFx?.update(dt, this.camera);
      this.particleField?.update(dt, this.camera);
      this.invasion?.update(frameDt);
      this.vehicleDestructionFX?.update(dt);
      this.conquestAmbience?.update(dt, this.camera);
      this.weatherView?.update(dt, this.camera);
      // A replay streams the ground around its own camera (a killer across a large map).
      this.worldview.update(dt, this.killcam?.active ? this.killcam.camera : this.camera, { targetFps: this.frameRate.targetFps });
      // After the terrain rebuild budget: proxies swap in the frame their chunk rebuilt.
      this.structureFx?.update(frameDt, this.net?.presentedServerTime?.(performance.now()) ?? null);
      this.bridgeFx?.update(frameDt);
      this.supplyAudio?.update(this.player?.medkit);
      this.mapEventFx?.update(frameDt, { match: this.matchState, mapId: this.mapMeta?.id ?? null, selfTeam: this.selfRow?.team ?? null,
        reducedMotion: displaySettings().reducedMotion });
      const objectiveTime = Number.isFinite(this.serverNow) ? this.serverNow + Math.max(0, now - (this.smokeObservedAt || now)) : null;
      this.interactProps?.update({ match: this.matchState, mapId: this.mapMeta?.id ?? null, nowMs: now, serverNow: objectiveTime });
      this.sndAudio?.update(this.matchState, objectiveTime, now, this.killcam?.active);
    } catch (error) { this.phaseError('fx/rig', error); }
    try {
      if (this.build) {
        this.build.update();
        const model = this.build.readModel();
        this.hud.setBuildState(model.active ? model : null);
        this.hud.setSelectedStructure(model.active ? model.kind : null);
      }
    } catch (error) { this.phaseError('build', error); }
    try {
      const view = this.net?.interpolate(performance.now());
      const presentedPlayers = this.spectator?.ensureTargetPresent(view?.players)
        || view?.players;
      this._presentedPlayers = presentedPlayers || null;
      if (presentedPlayers) this.roster.sync(presentedPlayers, dt, now, this.matchState?.mode === 'ttt');
      this.invasion?.afterAvatars(dt);
      // Conquest canopies and ejection seats ride the presented bodies (own body: predicted state).
      this.vehicleFx?.parachutes.sync(this.playersCache, { selfId: this.myId, selfTeam: this.selfRow?.team ?? null, dt,
        positionOf: id => this.roster.positionOf(id),
        local: this.player.alive ? { pos: this.player.physics.pos, yaw: this.player.view.yaw, chute: this.player.physics.chute } : null });
      if (!dying) this.spectator?.update(presentedPlayers, dt, spectatorLook);
      this.roster.updateLabels(this.camera,
        (origin, direction, distance) => this.worldview.pickCameraRay(origin, direction, distance),
        this.matchState?.mode, this.selfRow?.team, (from, to) => this.smokeObscures(from, to));
    } catch (error) { this.phaseError('net/interp', error); }

    const spectating = this.spectator?.active === true;
    this.tttControls?.update();
    this.bastionStragglers?.update(this);
    this.syncTouchContext();
    this.syncAimAssist(now);
    this.syncDeviceInfo(now);
    if (this.rig?.root) {
      this.rig.root.visible = this.rt.shouldShowViewmodel({
        spectating: spectating || dying || seated || droneCamera || frozenCamera || invasionCamera,
        scopeActive: this.weapon?.scopeActive,
      });
    }
    // The headless body stays in shot while the head flies off it.
    if (((spectating && !dying) || seated || invasionCamera) && this.ownBody?.group) this.ownBody.group.visible = false;

    const beamAim = this.weapon.def.id === 'lance'
      ? this.worldview.pickCameraRay(this.camera.position, fwdFromAngles(this.player.shotYaw, this.player.shotPitch), HITSCAN_REACH)
      : null;
    const reticle = this.rt.projectAimReticle(this.camera, this.player.shotYaw, this.player.shotPitch);
    const launcherSight = this.sampleLauncherSight(now, seated);
    const weaponModel = this.weapon.readModel(now);
    if (weaponModel.wid === 'quarry') weaponModel.quarryPitch = this.player.shotPitch;
    // RIPTIDE pips: the HUD's in-flight, embedded and fabrication split lives with the
    // disc presentation (server launch/explode/glaiveStock events); `mag` stays authoritative.
    if (weaponModel.glaive) {
      weaponModel.glaive = { ...weaponModel.glaive, ...(this.effects?.glaiveHudState?.() || {}) };
    }
    this.hud.setState({
      crosshairX: reticle.x,
      crosshairY: reticle.y,
      crosshairDistance: beamAim?.t ?? 20,
      crosshairFov: this.camera.fov,
      crosshairHeight: viewport.innerHeight,
      hp: this.player.hp,
      medkit: this.player.medkit,
      armor: this.selfRow?.armor ?? 0,
      ...weaponModel,
      panic: this.player.panic,
      pain: this.player.pain,
      crouching: this.player.crouchBool,
      spawnProtected: this.player.spawnProtected,
      yawDeg: ((-this.player.view.yaw * 180 / Math.PI) % 360 + 360) % 360,
      alive: this.player.alive,
      grenades: this.selfRow?.grenades ?? 0,
      grenadeType: Math.max(0, this.activeGrenadeIndex()),
      grenadeReady: this.input.getReadyGrenade?.() ?? this.input.getGrenadeType(),
      grenadeCharge: this._grenadeCharging ? this.player.input.getGrenadeCharge(now) : 0,
      grenadeCharging: this._grenadeCharging,
      grenadePower: this.input.getGrenadePower?.(),
      grenadePowerIndex: this.input.getGrenadePowerIndex?.(),
      claymorePlacementValid: this._claymorePlacementValid,
      grenadeCook01: this._grenadeCook01,
      grenadeCookLeftMs: this._grenadeCookLeftMs,
      grenadePouchOpen: this.grenadePouch.open,
      grenadePouchHover: this.input.getGrenadePouchHover?.() ?? -1,
      grenadeDenied: this._grenadeFeedback.denied || null,
      grenadeAdvancedTo: this._grenadeFeedback.advanced || null,
      grenadeReadiedAt: this._grenadeFeedback.readiedAt,
      grenadePinBackAt: this._grenadeFeedback.pinBackAt,
      grenadePinBackReason: this._grenadeFeedback.pinBackReason,
      grenadeChaos: this.selfRow?.chaosUpgrades ?? 0,
      holdingBreath: !!this.player.aimMotion?.holdingBreath,
      breath01: this.player.aimMotion?.breathRemaining01 ?? 1,
      canHoldBreath: !!this.player.aimMotion?.canHoldBreath,
      breathExhausted: !!this.player.aimMotion?.breathExhausted,
      scopeZoom: this.player.scopeZoom,
      scopeFovDeg: this.camera?.fov,
      launcherSight,
    });
    sfx.breath(this.player.aimMotion?.breathEvent);
    sfx.painMoan(this.player.pain, now, {
      active: this.player.alive && !spectating && !document.hidden && !this.hud.settingsOpen,
      holding: !!this.player.aimMotion?.holdingBreath,
    });
    sfx.panicBreath(this.player.panic, now, {
      active: this.player.alive && !spectating && !document.hidden && !this.hud.settingsOpen,
      holding: !!this.player.aimMotion?.holdingBreath,
    });
    const hp = this.player.hp;
    const hpDanger = this.player.alive && hp < 35 ? (35 - hp) / 35 : 0;
    // Full panic alone throbs at 60% of near-death intensity: fear you can hear.
    const panicDanger = this.player.alive ? this.player.panic * 0.6 : 0;
    sfx.dangerPulse(Math.max(hpDanger, panicDanger), now);
    this._postFrame.smokeFields = this.smokeFields;
    this._postFrame.smokeNow = (this.serverNow || 0) + Math.max(0, now - (this.smokeObservedAt || now));
    this._postFrame.time = now / 1000;
    this._postFrame.burning = this.player.alive ? Math.min(1, this.player.burning * 2) : 0;
    this.post.reducedMotion = displaySettings().reducedMotion;
    this._postFrame.panic = this.player.alive ? this.player.panic : 0;
    this._postFrame.pain = this.player.alive ? this.player.pain : 0;
    this._postFrame.scopeActive = !!this.weapon?.scopeActive;
    this.roster.updateMuzzleLights(this.muzzleLights,
      this.rig.root.visible ? this.rig.flashLight : null, this.camera);
    // A tank cannon flash takes the remote muzzle-light slot for 90 ms.
    this.vehicleFx?.applyMuzzleLight();
    const replaying = this.killcam?.update(frameDt, this.camera.aspect, this.session.baseFov);
    // The listener follows the rendered view, including seat, spectator and camera roll.
    // In a replay the killcam sets it just before playing its recorded events.
    try {
      const view = replaying ? this.killcam.camera : this.camera;
      if (!replaying) sfx.setListener({ pos: view.position.toArray(), quaternion: view.quaternion });
      // Keep emitter selection, seat acoustics and ambience on the same timeline as the listener.
      const replay = replaying ? this.killcam.sample : null;
      const latest = replaying ? null : this.net?.latestSnapshots?.at(-1);
      const self = replaying ? replay?.players.get(this.killcam.clip?.killer) : this.selfRow;
      const vehicles = replay?.vehicles ? Array.from(replay.vehicles.values()) : latest?.vehicles;
      this.vehicleAudio?.update(vehicles, view.position, { self, groundFires: latest?.fireFields });
      this.mapSoundscape?.update(dt, view);
      this.conquestSoundscape?.update(dt, view, { match: this.matchState, selfTeam: self?.team,
        inVehicle: replaying ? self?.vehicleId != null : !!this.vehicleController?.active });
    } catch (error) { this.phaseError('spatial audio', error); }
    // A finished or skipped replay hands over to the mode's own respawn screen at once.
    const replayHold = !!(this.killcam?.active || this.killcam?.pending);
    if (this._replayHold && !replayHold) this.conquestHud?.syncReplay?.();
    this._replayHold = replayHold;
    this.liveEffectsGroup.visible = !replaying;
    this.liveAvatarsGroup.visible = !replaying;
    // The live hulls stand where they are now; the replay draws its recorded ones.
    if (this.vehicleView) this.vehicleView.group.visible = !replaying;
    this.worldview.powerups.group.visible = !replaying;
    // Character light probe, material patching and contact blobs (contact-shadows.js).
    const characterFrame = this._characterFrame ||= { camera: null, dt: 0, roster: null, bodyPosition: null, vehicles: null };
    characterFrame.camera = replaying ? this.killcam.camera : this.camera;
    characterFrame.dt = frameDt;
    characterFrame.roster = replaying ? this.killcam.roster : this.roster;
    characterFrame.bodyPosition = !replaying && !spectating && this.player.alive ? this.player.pos : null;
    characterFrame.vehicles = replaying ? this.killcam.vehicles : this.vehicleView;
    characterFrame.structureFx = replaying ? this.killcam.structure : this.structureFx;
    characterFrame.impacts = replaying ? this.killcam.impacts : this.effects?.impacts;
    this.worldview.presentCharacters?.(characterFrame);
    const renderStart = performance.now();
    if (renderFrame) this.gpuTimer?.begin();
    if (renderFrame && replaying) {
      this._postFrame.smokeFields = this.killcam.sample.smokeFields;
      this._postFrame.smokeNow = this.killcam.sample.time;
      this._postFrame.panic = this._postFrame.pain = this._postFrame.burning = 0;
      this._postFrame.scopeActive = this.killcam.scopeActive;
      this.post.render(this.worldview.scene, this.killcam.camera, this._postFrame);
    } else if (renderFrame) this.post.render(this.worldview.scene, this.camera, this._postFrame);
    if (renderFrame) this.gpuTimer?.end();
    const cpuEnd = performance.now();
    const frameStats = this.frameRate.end(cpuEnd - cpuStart, renderFrame ? cpuEnd - renderStart : 0, this.gpuTimer?.ms ?? null);
    // Callbacks a frame cap skips still cost script time; the governor weighs all of it against the drawn frame.
    this._cpuSeconds += (cpuEnd - cpuStart) / 1000;
    if (frameStats.ready) frameStats.renderScale = this._renderScale;
    if (renderFrame) matchRecorder.frame(frameAt, cpuEnd - cpuStart, this.net?.networkStats, this.frameRate.targetFps, this.loadGovernor?.snapshot);
    this.hud.setTelemetry(frameDt, this.net?.networkStats, now, frameStats);
  }

  /** Load level and dynamic resolution. Runs before the frame draws, because resizing clears the canvas. */
  adaptPerformance(at) {
    const seconds = (at - this._lastRenderAt) / 1000, cpuSeconds = this._cpuSeconds;
    this._lastRenderAt = at;
    this._cpuSeconds = 0;
    const targetFps = this.frameRate.targetFps, gpuMs = this.gpuTimer?.ms ?? null;
    const dynamic = dynamicResolution();
    this.loadGovernor.update(seconds, { scriptSeconds: cpuSeconds, gpuMs, targetFps, resolution: dynamic ? this.resolution : null });
    // A failed post chain retries on every size change; leave it alone.
    if (this.post.failed) return;
    if (!dynamic) this.resolution.reset();
    else this.resolution.update(seconds, { cpuSeconds, gpuSeconds: gpuMs == null ? null : gpuMs / 1000, targetFps });
    if (this.resolution.scale !== this._renderScale) this.resize();
  }

  /** A new match: every measurement starts over. */
  resetPerformance() {
    this.frameRate.software = !!this.rt?.softwareRendering?.();
    this.resolution.reset();
    this.gpuTimer?.reset();
    this.loadGovernor.reset({ floor: this.graphics?.loadFloor });
    this._cpuSeconds = 0;
  }

  /** Tell AUTO how this match ran on its tier (gpu-class.js); on leaving it, and when the tab closes under it. */
  recordPerformance() {
    const { match } = this.loadGovernor;
    if (!this.graphics || !(match.seconds > 0)) return;
    this.rt?.recordMatch?.({ renderer: this.rt.readGpuName?.(), tier: this.graphics.name, seconds: match.seconds,
      slowShare: match.bad / match.seconds, strainedShare: match.strained / match.seconds });
    match.seconds = match.bad = match.strained = 0;
  }

  phaseError(phase, error) {
    this.__phases ||= {};
    if ((this.__phases[phase] || 0) >= 5) return;
    this.__phases[phase] = (this.__phases[phase] || 0) + 1;
    console.error('[vb]', String(error?.message || error) + ' @' + phase);
  }

  disposeLiveResources() {
    clearTimeout(this._redeployCheck);
    this._redeployCheck = 0;
    sfx.stopAnnouncer();
    sfx.stopCosmetics();
    this._liveReticle = null;
    this._menuReturn = true;
    this.muzzleLights?.dispose();
    this.muzzleLights = null;
    this._loopGeneration++;
    if (this._rafId) cancelAnimationFrame(this._rafId);
    this._rafId = 0;
    this.running = false;
    this.clock?.stop();
    this.frameRate.reset();
    this.recordPerformance();
    this.loadGovernor.reset();
    sfx.stopPainMoans();
    sfx.setWorld(null);
    this._pendingAuthoritativeSnapshots = [];
    this._receivedTicks = [];
    this._bootBlockDeltas = null;
    this._lastConsumedSnapSeq = null;
    this.titanfall?.dispose(); this.titanfall = null;
    this.invasion?.dispose(); this._invasionReady?.dispose(); this.invasion = this._invasionLoad = this._invasionReady = null;
    this.vehicleController?.dispose(); this.vehicleController = null;
    this.fpvPilot?.clear(); this.fpvPilot = null;
    this.fpvTransition = null; this._fpvLastTelemetry = null;
    delete document.body.dataset.fpvHandset;
    this.vehicleView?.dispose(); this.vehicleView = null;
    this.vehicleDestructionFX?.dispose(); this.vehicleDestructionFX = null;
    this.vehicleFx?.dispose(); this.vehicleFx = null;
    this.conquestAmbience?.dispose(); this.conquestAmbience = null;
    this.weatherView?.dispose(); this.weatherView = null;
    this.mapSoundscape?.dispose(); this.mapSoundscape = null;
    if (this.conquestSoundscape) { this.conquestSoundscape.dispose(); this.conquestSoundscape = null; sfx.unloadConquestBank?.(); }
    this.structureFx?.dispose(); this.structureFx = null;
    this.bridgeFx?.clear(); this.bridgeFx = null;
    this.supplyAudio = null;
    this.sndAudio = null;
    this.mapEventFx?.clear(); this.mapEventFx = null;
    this.interactProps?.clear(); this.interactProps = null; this.interactAnim = null;
    this.particleField?.dispose(); this.particleField = null;
    this.cameraShake = null;
    this.vehicleAudio?.dispose(); this.vehicleAudio = null;
    this.conquestHud?.dispose(); this.conquestHud = null; this._ownKitUnlocks = null;
    this.conquestTips?.dispose(); this.conquestTips = null;
    this.teamPings?.dispose(); this.teamPings = null;
    this.objectiveCues?.dispose(); this.objectiveCues = null;
    this.hud.spectator?.setSuppressed(false);
    this._vehicleSendAt = 0;
    this._vehicleControlSample = null;
    this.feedback?.dispose();
    this.runHud?.dispose();
    this.tttControls?.dispose();this.tttControls=null;
    this.bastionStragglers?.dispose(); this.bastionStragglers = null;
    this.matchScene?.end();
    this.matchScene = null;
    this.killcam?.dispose();
    this.killcam = null;
    this.deathFade?.dispose();
    this.deathFade = null;
    this._deathAt = null;
    this.spectator?.dispose();
    this.build?.dispose();
    this.build = null;
    this.hud.setBuildState?.(null);
    this.roster?.dispose();
    this.weapon?.dispose();
    if (this.ownBody) {
      this.worldview?.scene.remove(this.ownBody.group);
      this.rt.disposeFirstPersonBody(this.ownBody);
    }
    if (this.rig) {
      this.rig.onReloadClick = null;
      this.rig.onShellEject = null;
      this.rig.onBoltClack = null;
      this.rig.onGrenadeCue = null;
    }
    this.rig?.dispose();
    this.effects?.dispose();
    this.worldview?.dispose();
    this.weaponWheel.reset();
    this._wheelCapturedThisFrame = false;
    this.input?.cancelGrenade?.('reset');
    this.grenadePouch?.reset();
    this.input?.consumeGrenadeUiEvents?.(); // stale pulses must not flash in the next session
    this.input?.setSpectatorEnabled?.(false);
    this.input?.setUiCapture?.(null);
    this.input?.setBuildMode?.(false);
    this._grenadeNextTickMs = 0;
    this._grenadeFeedback = this._grenadeFeedback || { denied: 0, advanced: 0, readiedAt: null, pinBackAt: null, pinBackReason: null };
    Object.assign(this._grenadeFeedback, { denied: 0, advanced: 0, readiedAt: null, pinBackAt: null, pinBackReason: null });
    this._launcherRangefinder = null;
    this._fpvFrozen = null;
    this._presentedPlayers = null;
    this._replayHold = false;
    this._fpvFireLatch = false;
    this._seatReloadQueued = false;
    this._seatCancelChargeQueued = false;
    this._inputVehicleSeatKey = '';
    this._battlefieldFog = false;
    this._padScoreboard = false;
    this._deviceKey = '';
    this.feedback = this.spectator = this.roster = this.weapon = this.ownBody = null;
    this.runHud = null;
    this.rig = this.effects = this.worldview = this.mapMeta = null;
    this.liveEffectsGroup = this.liveAvatarsGroup = null;
    this.playersCache = Object.freeze([]);
    this.matchState = this.selfRow = this.serverNow = null;
    this.smokeFields = [];
    this.player?.resetForMenu({ baseFov: this.session.baseFov });
  }

  disposeTerminalResources() {
    if (this._disposed) return;
    this._disposed = true;
    if (this._debugInterval) clearInterval(this._debugInterval);
    if (this._onDebugError) window.removeEventListener('error', this._onDebugError, true);
    document.removeEventListener('visibilitychange', this._onFrameVisibility);
    window.removeEventListener('pagehide', this._onPageHide);
    this.player?.dispose();
    this.post?.dispose();
    this.post = null;
    this.shaderMonitor?.dispose?.();
    this.shaderMonitor = null;
    this.renderer?.dispose();
  }
}

const debugParams = new URLSearchParams(location.search);
const debugMode = debugParams.has('debug');
const debugWeapon = debugParams.get('weapon') || '';
const debugAds = debugParams.has('ads');
const debugUi = debugParams.get('ui') || '';
const shaderDisabled = ['0', 'off', 'false'].includes(debugParams.get('shader'));
const game = new Game();

window.__vb = {
  get stats() {
    const info = game.renderer?.info || { memory: {}, render: {} };
    const player = game.player;
    const hist = {};
    if (game.worldview) {
      for (const child of game.worldview.scene.children) hist[child.type] = (hist[child.type] || 0) + 1;
    }
    const snapshots = game.net?.latestSnapshots || [];
    const turn = game.player?.weaponAim?.turn || game.rig?.turnLag;
    const weapon = game.weapon ? WEAPON_IDS[game.weapon.slot] : null;
    const def = game.weapon?.def;
    const counters = game.roster?.counters || {};
    const pos = player?.pos;
    return {
      localId: game.myId,
      alive: !!player?.alive,
      running: game.running,
      assets: assets.status,
      frameRate: game.frameRate.snapshot,
      load: game.loadGovernor.snapshot,
      hp: player?.hp ?? 100,
      feet: pos && [pos.x, pos.y, pos.z].every(Number.isFinite) ? { x: pos.x, y: pos.y, z: pos.z } : null,
      grounded: !!player?.physics?.grounded, chute: player?.physics?.chute ?? 0,
      vehicle: game.vehicleController?.vehicle ? { ...game.vehicleController.vehicle } : null,
      vehicleSeat: game.vehicleController?.active ? {
        id: game.vehicleController.seatId, role: game.vehicleController.role,
        canDrive: game.vehicleController.isDriver, canFire: game.vehicleController.canFire,
      } : null,
      vehicles: game.net?.latestSnapshots?.at(-1)?.vehicles || [],
      vehicleDestruction: game.vehicleDestructionFX?.stats || null,
      vehiclePrewarm: game.vehicleView?.prewarmStats ?? null,
      vehicleDrivers: [...(game.vehicleView?.items?.values() || [])].filter(item => item.driver).map(item => ({
        vehicleId: item.row?.id,
        playerId: item.driver.playerId,
        visible: item.driver.avatar.group.visible,
      })),
      players: snapshots.at(-1)?.players || [],
      crouching: !!player?.crouchBool,
      pitch: player?.view.pitch ?? 0,
      yaw: player?.view.yaw ?? 0,
      weapon,
      weaponAttachments: def?.attachments || { optic: "standard", grip: "standard" },
      weaponHandling: def?.handling || null,
      weaponAnimation: game.rig?.stressDiagnostics?.() ?? null,
      weaponWeightKg: Number.isFinite(def?.weightKg) ? def.weightKg : null,
      flameStream: {
        active: !!game.weapon?.flameFiring,
        particles: game.effects?.flames?.geometry.instanceCount || 0,
        fuel: game.weapon?.ammoOf('flamethrower').mag ?? 0,
      },
      throwable: {
        type: GRENADE_TYPE_IDS[game.input.getGrenadeType()],
        ready: GRENADE_TYPE_IDS[game.input.getReadyGrenade?.()] ?? null,
        pouchOpen: !!game.grenadePouch.open,
        counts: game.selfRow?.grenades || [],
        active: !!game.rig?.grenadeActive,
        held: !!game.rig?._throwableHands.held,
        visible: !!(game.rig?.root.visible && game.rig?._throwableHands.root.visible && game.rig?._throwableHands.grip.visible),
        armed: !!game.rig?._throwableHands._armed,
      },
      fireFields: game.effects?.fireFields.fields.size || 0,
      smokeFields: game.smokeFields?.length || 0,
      killcam: { active: !!game.killcam?.active, frames: game.killcam?.history.frames.length || 0,
        killer: game.killcam?.clip?.killer || null, time: game.killcam?.sample?.time ?? null },
      adsT: game.weapon?.adsT ?? null,
      rigAdsT: game.rig?.currentAdsT01 ?? null,
      cameraFov: game.camera?.fov ?? null,
      gunLag: Number.isFinite(turn?.yaw) && Number.isFinite(turn?.pitch) ? {
        yaw: turn.yaw,
        pitch: turn.pitch,
        speed: turn.speed,
        maxSpeed: turn.maxSpeed,
      } : null,
      settingsOpen: !!game.hud.settingsOpen,
      volume: game.session.masterVolume,
      fov: game.session.baseFov,
      panic: player?.panic ?? 0,
      exhaustion: player?.exhaustion ?? 0,
      pain: player?.pain ?? 0,
      spawnProtected: !!player?.spawnProtected,
      ownBodyVisible: !!game.ownBody?.group.visible,
      dyingAvatars: counters.dyingAvatars || 0,
      runningAvatars: counters.runningAvatars || 0,
      maxAvatarSpeed: counters.maxAvatarSpeed || 0,
      scopeActive: !!game.weapon?.scopeActive,
      scopeZoom: player?.scopeZoom ?? 1,
      recoilClimb: { ...(player?.recoilClimb || {}) },
      reconcileOffset: player ? Math.hypot(
        player.reconcileOffset.x,
        player.reconcileOffset.y,
        player.reconcileOffset.z,
      ) : 0,
      device: game.input.deviceInfo(),
      shader: game.post?.stats || null,
      shaderErrors: game.shaderMonitor?.errors.slice() || [],
      shaderWarmup: game.shaderWarmup || null,
      geometries: info.memory.geometries ?? 0,
      textures: info.memory.textures ?? 0,
      drawCalls: info.render.calls ?? 0,
      triangles: info.render.triangles ?? 0,
      // The mesh pieces of this join (engine/mesh-pieces), null on other maps or with ?pieces=0.
      pieces: game.worldview?.meshPieces ? (({ cells, tris, verts, bytes, ms }) => ({
        tier: game.worldview.meshPieces.tier ?? null, cells, tris, verts, bytes, ms: Math.round(ms) }))(game.worldview.meshPieces.stats) : null,
      sceneObjects: game.worldview?.scene.children.length || 0,
      hist,
      ringLen: snapshots.length,
      lastSnapAgeMs: snapshots.length
        ? Math.round(performance.now() - (snapshots[snapshots.length - 1].recvLocalMs || 0))
        : null,
      ping: Math.round(game.net?.ping || 0),
      network: game.net ? { ...game.net.networkStats } : null,
      avatars: game.roster?.size || 0,
      chunks: game.worldview?.chunkStore.stats || null,
      structure: game.structureFx?.stats ?? null,
      rigidFragments: game.effects?.impacts?.breaks?.rigid?.spawned ?? null,
      lightBake: game.worldview?.lightVolume ? (({ bakeMode, buildMs, classifyMs, bakeMs, workerMs, workerClassifyMs, workerStartMs, workerReplyMs }) => ({
        bakeMode, buildMs, classifyMs, bakeMs, workerMs, workerClassifyMs, workerStartMs, workerReplyMs }))(game.worldview.lightVolume) : null,
      renderDistance: game.worldview?.renderDistanceProfile ? {
        cameraFar: game.camera?.far,
        fogDensity: game.worldview.scene.fog?.density,
        profile: game.worldview.renderDistanceProfile,
      } : null,
      damagedBlocks: game.net?.blockDamage?.size || 0,
      acoustics: sfx.acousticsDiagnostics(),
      invasion: game.invasion?.debugState() ?? null,
    };
  },
  get wheelOpen() { return game.weaponWheel.open; },
};

if (debugMode) {
  // Capture tools: aim the view and send a buy-frame action (Invasion debug commands).
  window.__vb.look = (yaw, pitch) => {
    const view = game.player?.view;
    if (!view) return false;
    if (Number.isFinite(yaw)) view.yaw = yaw;
    if (Number.isFinite(pitch)) view.pitch = pitch;
    return true;
  };
  window.__vb.act = (action) => !!game.net?.buyWeapon?.(action);
}

if (debugMode) {
  const root = document.documentElement;
  const seen = new Map();
  let debugUiOpened = false;
  game._debugInterval = setInterval(() => {
    try {
      const stats = window.__vb.stats;
      if (debugUi === 'settings' && !debugUiOpened) {
        debugUiOpened = true;
        game.hud.openSettings();
      }
      if (game.worldview) {
        for (const child of game.worldview.scene.children) {
          if (!seen.has(child.uuid)) seen.set(child.uuid, child.type + '|' + (child.name || ''));
        }
      }
      const kinds = {};
      for (const tag of seen.values()) kinds[tag] = (kinds[tag] || 0) + 1;
      root.dataset.vbStats = JSON.stringify({
        ...stats,
        aliveKinds: Object.fromEntries(Object.entries(kinds).filter(([, count]) => count < 300)),
        phaseErrs: game.__phases || null,
      });
    } catch {}
  }, 500);
  game._onDebugError = (event) => {
    const failedResource = event?.target?.currentSrc || event?.target?.src || '';
    const detail = event?.message || event?.error?.message ||
      (failedResource ? `resource failed: ${failedResource}` : '');
    if (detail) root.dataset.vbLastError = String(detail);
  };
  window.addEventListener('error', game._onDebugError, true);
}

const accountKeybindings = new AccountKeybindings();
window.addEventListener('vb-account-change', event => accountKeybindings.setAccount(event.detail.user?.id || null));
let accounts = null;
let career = null;

/** Leaving a match: drop the snapshot-driven reticle, restore the menu loadout, then re-read the career. */
function returnToMenuPresentation() {
  resetLocalPresentation();
  const activeCareer = career || menuBoot?.career || null;
  if (activeCareer) {
    if (activeCareer.profile) applyLocalPresentation(activeCareer.profile.equipped);
    Promise.resolve().then(() => activeCareer.refresh()).catch(() => {});
  } else if (menuBoot) {
    void menuBoot.ensureCareer().then((c) => c?.refresh()).catch(() => {});
  }
}

/** Count matching resource responses while `run` is pending; detail is files and bytes. */
function observeResources(pattern, report, run) {
  let files = 0, bytes = 0, observer = null;
  const note = (entries) => {
    for (const entry of entries) {
      if (!pattern.test(entry.name)) continue;
      files++;
      bytes += entry.transferSize || entry.encodedBodySize || 0;
    }
    const size = formatBytes(bytes);
    report({ detail: `${files} FILES${size ? ` · ${size}` : ''}` });
  };
  try {
    observer = new PerformanceObserver((list) => note(list.getEntries()));
    observer.observe({ type: 'resource', buffered: false });
  } catch { /* the detail line is optional */ }
  return Promise.resolve().then(run).finally(() => observer?.disconnect());
}

/** Warm the HTTP cache for the skyboxes and HUD icons the first match will request. */
export async function prefetchArt(report) {
  const grenadeIcon = (id) => assetUrl(`./assets/grenades/hud/${id}.png`);
  const urls = [...new Set([
    ...Object.keys(MAP_LABELS).map((map) => mapAtmosphere(map)?.skybox).filter(Boolean).map(assetUrl),
    ...WEAPON_IDS.map(weaponImagePath),
    ...Object.values(DEPLOYABLE_ART).map(assetUrl),
    ...GRENADE_TYPE_IDS.map(grenadeIcon),
  ])];
  let done = 0;
  await Promise.allSettled(urls.map(async (url) => {
    try { await fetch(url, { priority: 'low' }); } catch { /* optional warm-up */ }
    done++;
    report({ done, total: urls.length, detail: `${done} / ${urls.length} FILES` });
  }));
  return urls.length;
}

// Small "preparing assets 2 / 6" line in the menu; hidden once idle or in a match.
const assetStatusDom = {
  root: document.getElementById('asset-status'),
  count: document.getElementById('asset-status-count'),
  label: document.getElementById('asset-status-label'),
  detail: document.getElementById('asset-status-detail'),
};
function renderAssetStatus() {
  if (menuBoot?.renderAssetStatus) { menuBoot.renderAssetStatus(); return; }
  const { root, count, label, detail } = assetStatusDom;
  if (!root) return;
  const status = assets.status;
  const inMatch = document.getElementById('hud')?.classList.contains('hidden') === false;
  root.hidden = status.idle || inMatch;
  const countText = `${status.done} / ${status.total}`;
  if (count.textContent !== countText) count.textContent = countText;
  const labelText = status.active?.label || '';
  if (label.textContent !== labelText) label.textContent = labelText;
  const detailText = status.active?.detail || '';
  if (detail.textContent !== detailText) detail.textContent = detailText;
}

export function installMatchRuntime(rt) {
  runtime = rt;
  applySnapshotBlocks = rt.applySnapshotBlocks;
  // Knowing the GPU before the first match lets the settings name AUTO's pick, and warns before a slide show starts.
  setTimeout(() => {
    rt.probeGpuName();
    if (rt.softwareRendering() && !game.running) game.hud.showJoinState(rt.SOFTWARE_RENDERING_WARNING, 'err');
  }, 500);
}

export function preloadAudioSamples() {
  return sfx.preloadSamples();
}

export function getMenuHistory() {
  return game.hud.menuHistory;
}

export function attachLobbyBrowser(browser) {
  if (browser && !browser.navigation) browser.navigation = game.hud.menuHistory;
  if (browser && !game.hud.menu.browser) game.hud.menu.browser = browser;
}

export function startMenuMusicFromGesture() {
  void game.session.unlockAudioFromGesture();
  sfx.setMenuMusicVolume(musicVolume.value / 100);
  if (musicVolume.value > 0) Promise.resolve(sfx.startMenuMusic()).catch(() => {});
}

export function beginMenuAction(rawAction) {
  const action = { ...rawAction };
  if (action.mode === 'create' && action.directStart !== true && action.gameMode !== 'duel') {
    const gameMode = normalizeModeId(action.gameMode || 'fun', 'fun');
    action.gameMode = gameMode;
    action.map = mapForMode(gameMode, action.map || 'foundry');
    action.bots = !modeAllowsBots(gameMode) ? 0 : Math.max(0, Math.min(MAX_BOTS, Math.round(Number(action.bots) || 0)));
  }
  if (game.session.phase === 'idle') {
    game.session._phase = 'menu';
    game.session._pregame.replaceNet();
    game.session._menuMusicActive = true;
  }
  void game.session.begin(action);
}

/** SETTINGS in the main menu. The session keeps volume, view and input settings, so it takes the changes like in a match. */
export function openMenuSettings() {
  game.hud.settings.openFromMenu({ apply: settings => game.session.applySettings(settings), device: game.input.deviceInfo() });
}
game.hud.onMenuSettings = openMenuSettings;

export async function adoptMenuBoot(bootState) {
  if (game.session.phase === 'idle') {
    game.session._phase = 'menu';
    game.session._pregame.replaceNet();
    game.session._menuMusicActive = true;
    game.hud.menu.setPlayReady(true);
  }
  if (bootState.browser && !game.hud.menu.browser) game.hud.menu.browser = bootState.browser;
  const syncKeybindings = (payload) => {
    const uid = payload?.account?.user?.id || null;
    if (uid) void accountKeybindings.setAccount(uid);
  };
  if (bootState.bootstrap) syncKeybindings(bootState.bootstrap);
  else if (bootState.bootstrapPromise) void bootState.bootstrapPromise.then(syncKeybindings);
}

window.__vbMapCache = Object.freeze({
  get stats() {
    return {
      ...mapCache.stats,
      entries: mapCache.templates.size,
      frontierMetadata: globalThis.__vbFrontierMetaPrewarm || 'idle',
    };
  },
});

if (!menuBoot) {
  // Standalone direct import of main.js (e.g., capture/browser tests that import
  // /js/main.js without boot.js): define scheduler tasks and start non-blocking menu.
  assets.define('models', { label: 'WEAPON & OPERATOR MODELS', weight: 45,
    load: (report) => observeResources(/\/assets\/blender\//, report, () => import('./engine/blender-assets.js')) });
  assets.define('runtime', { label: 'ARENA & COMBAT SYSTEMS', weight: 25,
    load: (report) => observeResources(/\.js(\?|$)/, report, async () => {
      runtime = await import('./boot/match-runtime.js');
      applySnapshotBlocks = runtime.applySnapshotBlocks;
      return runtime;
    }) });
  assets.define('audio', { label: 'SOUND SAMPLES', weight: 10,
    load: (report) => observeResources(/\/assets\/audio\//, report, () => sfx.preloadSamples()) });
  assets.define('models-extra', { label: 'TITANFALL MODELS', weight: 10,
    load: (report) => observeResources(/\/assets\/blender\//, report, async () => {
      const mod = await import('./engine/blender-assets.js');
      await mod.loadExtraBlenderAssets();
      return mod;
    }) });
  assets.define('armory', { label: 'ARMORY', weight: 5,
    load: () => Promise.all([import('./ui/armory/weapon-bench.js'), import('./ui/model-viewer.js')]) });
  assets.define('art', { label: 'SKYBOXES & HUD ART', weight: 5, load: (report) => prefetchArt(report) });

  window.__vbAssets = Object.freeze({
    get status() { return assets.status; },
    get idle() { return assets.status.idle; },
    require: (ids, opts) => assets.require(ids, opts),
  });

  game.session.start();
  hudRef?.menu?.setPlayReady?.(true);
  window.__vbBoot?.phases && (window.__vbBoot.phases.menu = Math.round(performance.now() - window.__vbBoot.startedAt));

  // Hydrate account + career non-blocking in parallel via /api/bootstrap.
  void Promise.all([
    getBootstrap(),
    import('./ui/account-menu.js'),
    import('./ui/progression.js'),
  ]).then(async ([bootstrap, { AccountMenu }, { ProgressionTree }]) => {
    accounts = new AccountMenu({ onOpen: () => { if (career?.dialog?.open) career.close(); } });
    career = new ProgressionTree({ accounts });
    await accounts.start({ bootstrap: bootstrap?.account ?? null });
    window.__vbBoot?.phases && (window.__vbBoot.phases.account = Math.round(performance.now() - window.__vbBoot.startedAt));
    await career.start({ bootstrap: bootstrap?.career ?? null });
    window.__vbBoot?.phases && (window.__vbBoot.phases.career = Math.round(performance.now() - window.__vbBoot.startedAt));
  }).catch(() => {});

  const startBackgroundLoads = () => { void assets.startAll({ concurrency: 3 }); };
  setTimeout(() => { void import('./engine/map-meta-prewarm.js').then((m) => m.prewarmFrontierMetadata()).catch(() => {}); }, 1500);
  requestAnimationFrame(() => setTimeout(startBackgroundLoads, 0));
  setTimeout(startBackgroundLoads, 1000);
}
