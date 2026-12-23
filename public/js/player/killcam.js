import { createSniperScope, updateScopeOptics, scopeReticleKind } from '../ui/sniper-scope.js';
import { ballisticProfile } from '../../../shared/bullet-ballistics.js';
import { isScopeActive } from '../guns/scope-state.js';
import { configuredWeapon } from '../../../shared/weapon-attachments.js';
import { fovForZoom } from './local-player.js';
import { promptLabel, matchesBinding, isTypingTarget } from '../keybindings.js';
import * as THREE from '../vendor/three.module.js';
import { KillcamHistory, sampleKillcam } from './killcam-history.js';
import { KILLCAM } from '../../../shared/killcam-rules.js';
import { KillcamTerrain } from './killcam-terrain.js';
import { AvatarRoster } from '../avatar/avatar-roster.js';
import { TracerFX } from '../weapons/ballistics.js';
import { ProjectileFX } from '../weapons/projectiles.js';
import { ImpactFX, bulletSurfaceFor } from '../weapons/impacts.js';
import { ViewmodelRig } from '../guns/viewmodel.js';
import { EYE_HEIGHT, WEAPON_IDS, isScopedWeapon } from '../../../shared/combatmath.js';
import { stanceEye } from '../../../shared/player-stance.js';
import { LEAN, leanEyeOffset, leanPose } from '../../../shared/player-lean.js';
import { WEAPON_NAMES, THROWABLE_NAMES } from '../ui/hud-support.js';
import { viewport } from '../ui/viewport.js';
import { StructureFx } from '../fx/structure-fx.js';
import { ParticleField } from '../fx/particle-field.js';
import { VehicleCamera, seatViews } from '../session/vehicle-camera.js';
import { vehicleDef, mountAim } from '../../../shared/vehicle-defs.js';
import { raycastVoxels } from '../../../shared/raycast.js';
import { withShapes } from '../../../shared/world/voxel-shapes.js';
import { groundViewAccessor } from '../../../shared/world/ground-field.js';
import { standingView } from './match-scene.js';

/** Replay dust slots: one small particle field while a replay runs. */
const REPLAY_PARTICLES = 1024;

// Replay tail after the clip end, plus slack for the respawn snapshot's latency.
const TAIL_MS = 300;
const RESPAWN_SLACK_MS = 200;
/** The scene of the match ignores the skip control this long: hands are still busy with the match's end. */
const SCENE_SKIP_AFTER_MS = 500;
/** Replay view of a seat, best first: the hull stays in the picture (chase), else over the gun, else the seat's own. */
const REPLAY_SEAT_VIEWS = Object.freeze(['chase', 'mount', 'passenger', 'gimbal', 'cockpit']);

/** The seat view a replay uses for (type, seat): see REPLAY_SEAT_VIEWS. */
export function replaySeatView(type, seatId) {
  const views = seatViews(type, seatId);
  return REPLAY_SEAT_VIEWS.find(view => views.includes(view)) ?? views[0] ?? 'chase';
}

/**
 * Where the replay camera rides at one sample: `{ kind: 'seat', row, seatId, aimYaw, aimPitch }`
 * for a seated killer or a followed hull (clip.follow 'vehicle': an auto-titan, an empty
 * titan's crush), `{ kind: 'eye', target }` for a killer on foot, or null (the subject is gone).
 */
export function replaySubject(clip, sample) {
  const target = sample.players.get(clip.killer) || null;
  if (clip.follow === 'vehicle') {
    const row = sample.vehicles?.get(clip.focus.vehicleId);
    if (!row) return null;
    const def = vehicleDef(row.type ?? row.kind);
    const seat = def?.seats.find(entry => entry.drives) ?? def?.seats[0] ?? null;
    const aim = seat?.mounts?.length ? mountAim(row, seat.mounts[0]) : null;
    return { kind: 'seat', row, seatId: seat?.id ?? 'driver', aimYaw: aim?.yaw ?? row.yaw ?? 0, aimPitch: aim?.pitch ?? 0, target };
  }
  if (!target) return null;
  const vehicleId = target.vehicleId != null && target.state === 'alive' ? String(target.vehicleId) : null;
  const row = vehicleId ? sample.vehicles?.get(vehicleId) : null;
  if (row) {
    return { kind: 'seat', row, seatId: target.vehicleSeatId != null ? String(target.vehicleSeatId) : 'driver',
      aimYaw: Number.isFinite(target.yaw) ? target.yaw : row.yaw ?? 0, aimPitch: Number.isFinite(target.pitch) ? target.pitch : 0, target };
  }
  return { kind: 'eye', target };
}

/** Replay the shooter's report and release using the weapon's recorded presentation. */
export function playKillcamShot(event, { audio = null, tracers = null, rig = null, killer = null } = {}) {
  if (event.w === 'shell') {
    audio?.vehicleCannon?.(event.o, { weapon: event.vehicleWeapon });
    return 'cannon';
  }
  if (event.w !== 'quarry') tracers?.shoot(event);
  if (event.id === killer) {
    // The release frame no longer holds the block. Feed the recorded catch
    // back to the recoil spring before it chooses light or heavy motion.
    if (event.w === 'quarry' && event.block) rig?.setQuarry?.({ block: event.block });
    rig?.fire();
  }
  audio?.fire(event.w, event.w === 'quarry'
    ? { pos: event.o, block: event.block, charge: event.charge }
    : { pos: event.o, rounds: event.paths?.length, ...(Number.isFinite(event.charge) ? { charge: event.charge } : {}) });
  return 'fire';
}

export class Killcam {
  /**
   * `createVehicleView({ getBlock })` builds the replay's own hull view (a VehicleView; Conquest hulls and
   * Titanfall titans), `presentation({ parent, getBlock, viewerTeam })` the mode's replay presentation for bodies
   * (Titanfall pilots: `{ avatarState(row, avatar, dt), viewRoll(row, dt), frame(row, camera), dispose() }`).
   */
  constructor({ scene, getBlock, worldview = null, mapBytes = null, blockDamage = [],
    terrainTime = -Infinity, audio = null, now = () => performance.now(), onActivate = null, structureTier = 'medium',
    createVehicleView = null, presentation = null, mapId = null, batchBodies = false }) {
    this.batchBodies = batchBodies;
    this.mapId = mapId;
    this.scene = scene;
    this.getBlock = (x, y, z) => this.clip?.terrain
      ? this.clip.terrain.getBlock(x, y, z) : getBlock(x, y, z);
    // Shapes follow the same source as the blocks (docs/voxel-shapes.md).
    this.getBlock.shapeAt = (x, y, z) => this.clip?.terrain
      ? this.clip.terrain.shapeAt(x, y, z) : getBlock.shapeAt?.(x, y, z) ?? null;
    this.getBlock.hasShapes = () => (this.clip?.terrain
      ? this.clip.terrain.hasShapes : getBlock.hasShapes?.() ?? false);
    this.getBlock.groundField = groundViewAccessor(() => getBlock.groundField?.() ?? null, this.getBlock);
    this.worldview = worldview;
    this.audio = audio;
    this.now = now;
    this.onActivate = onActivate;
    this.structureTier = structureTier;
    this.createVehicleView = typeof createVehicleView === 'function' ? createVehicleView : null;
    this.presentationFactory = typeof presentation === 'function' ? presentation : null;
    /** The replay's hull view, built on the first replay with a hull and kept for the match. */
    this.vehicles = null;
    this.presentation = null;
    this._baseFov = 80;
    this.history = new KillcamHistory(mapBytes ? new KillcamTerrain(mapBytes, blockDamage, terrainTime) : null);
    this.active = false;
    this.group = new THREE.Group();
    this.group.name = 'killcam-replay';
    this.group.visible = false;
    scene.add(this.group);
    // The character-lit part of the replay (bodies, hulls, the replay viewmodel). Replayed effects
    // stay outside, like the live ones, so they reuse the programs linked at match load.
    this.actors = new THREE.Group();
    this.actors.name = 'killcam-actors';
    this.group.add(this.actors);
    this.camera = new THREE.PerspectiveCamera(80, 1, 0.04, 1500);
    this.camera.rotation.order = 'YXZ';
    this.actors.add(this.camera);
    this._raycast = (origin, direction, distance) => {
      const hit = raycastVoxels(this.getBlock,
        origin.x, origin.y, origin.z, direction.x, direction.y, direction.z, distance);
      // As WorldView.pickCameraRay: the boom looks past slender shaped parts by their fill.
      if (hit?.sub) hit.fill = this.getBlock.shapeAt(hit.x, hit.y, hit.z).fill;
      return hit;
    };
    // Seated killers and followed hulls: the stock seat cameras, wall-safe against the replay terrain.
    this.seatCamera = new VehicleCamera({ camera: this.camera, storage: null, getBaseFov: () => this._baseFov,
      raycast: this._raycast });
    this._seatKey = null;
    this.root = document.createElement('section');
    this.root.className = 'vb-killcam hidden';
    this.root.id = 'killcam-replay';
    this.root.setAttribute('aria-label', 'Killcam replay');
    this.root.innerHTML = `<div class="vb-killcam-hitmarker" aria-hidden="true"></div>
      <div class="vb-killcam-top"><span>REPLAY</span><b>KILLCAM</b><span class="vb-killcam-time"></span></div>
      <div class="vb-killcam-bottom"><span class="vb-killcam-name"></span><span class="vb-killcam-weapon"></span>
      <button type="button" id="killcam-skip">SKIP REPLAY <small></small></button>
      <div class="vb-killcam-progress"><i></i></div></div>
      <div class="vb-scene-line" hidden><b></b><span></span></div>`;
    this.scope = createSniperScope(this.root, 'killcam-');
    this.scopeActive = false;
    document.body.append(this.root);
    this.timeLabel = this.root.querySelector('.vb-killcam-time');
    this.hitmarker = this.root.querySelector('.vb-killcam-hitmarker');
    this.progress = this.root.querySelector('.vb-killcam-progress i');
    this.sceneLine = this.root.querySelector('.vb-scene-line');
    this.root.querySelector('button').addEventListener('click', () => this.stop());
    // The scene of the match has no button: a tap anywhere skips it.
    this.root.addEventListener('pointerdown', (event) => {
      if (this.clip?.scene && event.pointerType !== 'mouse') this._skipScene();
    });
    this._onKey = event => {
      if (event.defaultPrevented || isTypingTarget(event.target) || !matchesBinding(event, 'skipReplay')) return;
      // The key still held from the skip must not press the button of the result behind it.
      if (event.repeat && this._sceneSkipped) { event.preventDefault(); return; }
      this._sceneSkipped = false;
      if (!this.active) return;
      event.preventDefault();
      if (!this.clip.scene) this.stop();
      else if (!event.repeat) this._sceneSkipped = this._skipScene();
    };
    document.addEventListener('keydown', this._onKey);
  }

  /** Play a clip made elsewhere (the scene of the match, match-scene.js) from its first frame. */
  play(clip) {
    this.stop();
    this.clip = clip;
    this.replayStart = clip.start;
    if (clip.scene.still) {
      clip.still = standingView(clip.scene.focus, { raycast: this._raycast,
        solidAt: (x, y, z) => this.getBlock(x, y, z) > 0,
        from: clip.frames[0].players.find(row => row.id === clip.scene.actor && row.vehicleId === null) ?? null });
    }
    try { this._activate(); } catch (error) { this.stop(); throw error; }
    return true;
  }

  plays(clip) { return this.active && this.clip === clip; }

  _skipScene() {
    if (this.now() - this.started < SCENE_SKIP_AFTER_MS) return false;
    this.stop();
    return true;
  }

  /**
   * Cut the clip at the kill; with `delayMs` the replay waits (the local death
   * sequence owns the screen meanwhile) and drops just enough lead-in to finish
   * before the server respawn.
   */
  start(deathEvent, mode, { delayMs = 0 } = {}) {
    if (this.clip?.scene) return false;
    const clip = this.history.clip(deathEvent, mode);
    if (!clip) return false;
    this.stop();
    this.clip = clip;
    this.history.activeClip = clip;
    const delay = Math.max(0, Number(delayMs) || 0);
    const budget = KILLCAM.respawnMs - delay - TAIL_MS - RESPAWN_SLACK_MS;
    this.replayStart = Math.max(clip.start, Math.min(clip.killTime, clip.end - budget));
    if (delay > 0) {
      this.pendingAt = this.now() + delay;
      return true;
    }
    this._activate();
    return true;
  }

  get pending() { return this.pendingAt != null; }

  /** The skip button names the key or pad button in use; on touch the button itself is the control. */
  _syncSkipLabel() {
    const label = promptLabel('skipReplay', { touch: '', pad: 'A' });
    this.root.querySelector('#killcam-skip small').textContent = label;
  }

  _activate() {
    const clip = this.clip;
    this.pendingAt = null;
    this.onActivate?.();
    this.worldview?.setReplayTerrain(clip.terrain);
    this.previousTime = clip.start - 1;
    if (this.replayStart > clip.start) {
      // Apply block edits from the skipped lead-in before playing.
      const skipped = sampleKillcam(clip, this.replayStart, this.previousTime);
      clip.terrain?.apply(skipped.terrain);
      this.worldview?.updateReplayTerrain(skipped.terrain);
      this.previousTime = skipped.time;
    }
    this.sample = null;
    this.active = true;
    this.group.visible = true;
    this.root.classList.remove('hidden');
    this.root.classList.toggle('is-scene', !!clip.scene);
    this.sceneLine.hidden = !clip.scene;
    if (clip.scene) {
      this.sceneLine.querySelector('b').textContent = clip.scene.name;
      this.sceneLine.querySelector('span').textContent = clip.scene.deed;
    }
    this._syncSkipLabel();
    document.body.classList.add('is-replaying');
    this.root.querySelector('.vb-killcam-name').textContent = clip.name;
    this.root.querySelector('.vb-killcam-weapon').textContent =
      WEAPON_NAMES[clip.weapon] || THROWABLE_NAMES[clip.weapon] || 'ELIMINATED';
    // A followed hull is not the killer's eye: the killer's own body (if anywhere) stays visible.
    const ownId = clip.follow === 'vehicle' ? null : clip.killer;
    try {
      this.presentation = this.presentationFactory?.({ parent: this.actors, getBlock: this.getBlock,
        viewerTeam: () => this.sample?.players?.get(clip.killer)?.team ?? null }) ?? null;
    } catch (error) { this.presentation = null; console.warn('[vb] killcam presentation', error); }
    this.roster = new AvatarRoster({ scene: this.actors, mapId: this.mapId, getBlock: this.getBlock, getMyId: () => ownId, presentation: this.presentation, batchBodies: this.batchBodies });
    if (!this.vehicles && this.createVehicleView && clip.frames.some(frame => frame.vehicles?.length)) {
      try {
        this.vehicles = this.createVehicleView({ getBlock: this.getBlock });
        this.actors.add(this.vehicles.group);
      } catch (error) { this.vehicles = null; console.warn('[vb] killcam vehicles', error); }
    }
    // Large maps stream chunks around the view: load the replay's ground before its first frame.
    const first = clip.still ? null : replaySubject(clip, sampleKillcam(clip, this.replayStart, this.replayStart));
    const at = clip.still ?? (first?.kind === 'seat' ? first.row : first?.target);
    if (at && [at.x, at.z].every(Number.isFinite)) this.worldview?.setViewPosition?.({ x: at.x, y: at.y, z: at.z });
    const rim = this.worldview?.rim ?? null;
    this.tracers = new TracerFX(this.group, rim ? withShapes(rim.wrap(this.getBlock), this.getBlock) : this.getBlock, () => {});
    // Replayed discs steer home toward their owner's sampled position (the killer's too).
    this.impacts = new ImpactFX(this.group, this.camera, this.getBlock, this.mapId, rim);
    this.projectiles = new ProjectileFX(this.group, this.getBlock, { camera: this.camera, mapId: this.mapId,
      impacts: this.impacts, atlas: this.worldview?.atlas,
      getMuzzle: (id, own, out) => own && this.rig?.root?.visible
        ? this.rig.getMuzzleWorldPos(out) : this.roster?.muzzleWorldPos(id, out),
      getEntityPosition: (id) => {
        const player = this.sample?.players?.get(String(id));
        return player ? { x: player.x, y: player.y, z: player.z } : this.roster?.positionOf(id) || null;
      } });
    // Recorded collapses: the replay terrain and the events advance together, so no proxies.
    const chunkStore = this.worldview?.chunkStore;
    if (chunkStore && this.worldview.dimensions) {
      this.particles = new ParticleField({ scene: this.group, capacity: REPLAY_PARTICLES });
      this.impacts.setBreakField(this.particles, this.structureTier);
      this.structure = new StructureFx({ parent: this.group, mesher: chunkStore, getBlock: this.getBlock,
        dimensions: this.worldview.dimensions, fx: this.particles, chips: this.impacts, audio: this.audio,
        tier: this.structureTier, masking: false });
    }
    this.rig = new ViewmodelRig(this.camera);
    this.weapon = null;
    this.padHeld = true;
    this.started = this.now();
  }

  update(dt, aspect, fov) {
    if (this.pendingAt != null) {
      if (this.now() < this.pendingAt) return false;
      this._activate();
    }
    if (!this.active) return false;
    const elapsed = this.now() - this.started;
    const duration = this.clip.end - this.replayStart;
    if (elapsed >= duration + TAIL_MS) { this.stop(); return false; }
    const pads = typeof navigator !== 'undefined' ? navigator.getGamepads?.() || [] : [];
    const pressed = Array.from(pads).some(pad => pad?.buttons?.[0]?.pressed);
    if (pressed && !this.padHeld && (!this.clip.scene || elapsed >= SCENE_SKIP_AFTER_MS)) { this.stop(); return false; }
    this.padHeld = pressed;
    const sample = sampleKillcam(this.clip, this.replayStart + elapsed, this.previousTime);
    this.previousTime = sample.time;
    this.sample = sample;
    this.clip.terrain?.apply(sample.terrain);
    this.worldview?.updateReplayTerrain(sample.terrain);
    const { still } = this.clip, subject = still ? { kind: 'still', target: null } : replaySubject(this.clip, sample);
    if (!subject) { this.stop(); return false; }
    this._baseFov = fov;
    // Hulls first: a seat camera rides this frame's presented pose.
    if (this.vehicles) {
      this.vehicles.sync([...sample.vehicles.values()], [...sample.players.values()], subject.target, {});
      this.vehicles.update(dt, this.camera);
    }
    if (subject.kind === 'seat') return this._updateSeat(dt, aspect, subject, sample, elapsed);
    this._leaveSeat();
    if (still) {
      this.camera.position.set(still.x, still.y, still.z);
      this.camera.rotation.set(still.pitch, still.yaw, 0, 'YXZ');
      if (this.camera.aspect !== aspect || this.camera.fov !== fov) {
        this.camera.aspect = aspect; this.camera.fov = fov; this.camera.updateProjectionMatrix();
      }
      return this._presentAside(dt, sample, elapsed);
    }
    const target = subject.target;
    const lean = leanEyeOffset(target.leanT || 0, target.yaw, target.crouch ? 1 : 0);
    this.camera.position.set(target.x + lean.x, target.y + stanceEye(EYE_HEIGHT, target.crouch, target.proneT) + lean.y,
      target.z + lean.z);
    // A Titanfall pilot's wallrun rolls the view as it did for the killer.
    const pilotRoll = this.presentation?.viewRoll?.(target, dt) ?? 0;
    this.camera.rotation.set(target.pitch, target.yaw, -leanPose(target.leanT || 0) * LEAN.viewRoll + pilotRoll, 'YXZ');
    const weaponId = WEAPON_IDS[target.weapon] || 'rifle';
    const def = configuredWeapon(weaponId, {[weaponId]:target.attachments});
    const ads = target.adsT ?? (target.ads ? 1 : 0);
    this.scopeActive = isScopeActive({weapon:weaponId, scoped:def.scoped, ads,
      alive:target.state === 'alive', vaulting:target.vaulting,
      reloading:target.reloading, deploying:target.deploying, grenadeHandling:target.grenadeHandling});
    const zoom = Math.abs(target.scopeZoom - Math.max(1.5, def.zoom / 2)) < 1e-6
      ? Math.max(1.5, def.zoom / 2) : def.zoom;
    const adsFov = isScopedWeapon(def) || weaponId === 'minigun' ? fovForZoom(zoom, fov) : def.adsFov;
    const replayFov = fov + (adsFov - fov) * (1 - (1 - ads) ** 3);
    if (this.camera.aspect !== aspect || this.camera.fov !== replayFov) {
      this.camera.aspect = aspect; this.camera.fov = replayFov; this.camera.updateProjectionMatrix();
    }
    this.scope.classList.toggle('active', this.scopeActive);
    // The killer's launcher sight replays without a rangefinder return (readout "---").
    updateScopeOptics(this.scope, replayFov, ballisticProfile(def), viewport.innerHeight || undefined, scopeReticleKind(def));
    this.scope.querySelector('.scope-zoom-label').textContent = `${zoom.toFixed(1)}×`;
    this.rig.setCosmetics(target.cosmetics);
    const weapon = WEAPON_IDS[target.weapon] || 'rifle';
    if (weapon !== this.weapon) { this.rig.setWeapon(weapon); this.weapon = weapon; }
    if (weapon === 'quarry') {
      // Enter a clipped hold at its recorded age. Do not repeat the intake
      // or its sound when the extraction predates the replay's start.
      const heldSeconds = target.quarryHeldAt < this.replayStart
        ? (sample.time - target.quarryHeldAt) / 1000 : undefined;
      this.rig.setQuarry({ mag: target.mag?.[target.weapon], block: target.quarryBlock ?? 0,
        charge: target.charge ?? 0, heldSeconds });
    }
    this.rig.ads(ads);
    this.rig.update(dt, { mapId: this.mapId, speed: target.moveSpeed, crouch: target.crouch, proneT: target.proneT,
      grounded: target.grounded, shotYaw: target.yaw, shotPitch: target.pitch,
      viewRoll: this.camera.rotation.z });
    this.rig.root.visible = !this.scopeActive;
    this.audio?.setListener({ pos: this.camera.position.toArray(), quaternion: this.camera.quaternion });
    this.presentation?.frame?.(target, this.camera);
    this._playEvents(dt, sample, duration, elapsed);
    return true;
  }

  /** A seated killer or a followed hull: the seat's replay view (chase where it has one), no viewmodel. */
  _updateSeat(dt, aspect, subject, sample, elapsed) {
    const row = this.vehicles?.presentedRow(subject.row.id) || subject.row;
    const type = row.type ?? row.kind, key = `${type}:${subject.seatId}`;
    if (key !== this._seatKey) {
      this._seatKey = key;
      this.seatCamera.setView(type, subject.seatId, replaySeatView(type, subject.seatId), { remember: false });
    }
    if (this.camera.aspect !== aspect) this.camera.aspect = aspect;
    this.seatCamera.update(dt, { row, seatId: subject.seatId, aimYaw: subject.aimYaw, aimPitch: subject.aimPitch });
    const firstPerson = this.seatCamera.firstPerson || this.seatCamera.sight;
    this.vehicles?.setLocalView(firstPerson ? { id: row.id, seatId: subject.seatId, sight: this.seatCamera.sight } : null);
    return this._presentAside(dt, sample, elapsed);
  }

  /** A view that is nobody's eye: no scope, no weapon in hand. */
  _presentAside(dt, sample, elapsed) {
    this.scopeActive = false;
    this.scope.classList.toggle('active', false);
    if (this.rig) this.rig.root.visible = false;
    this.audio?.setListener({ pos: this.camera.position.toArray(), quaternion: this.camera.quaternion });
    this.presentation?.frame?.(null, this.camera);
    this._playEvents(dt, sample, this.clip.end - this.replayStart, elapsed);
    return true;
  }

  _leaveSeat() {
    if (this._seatKey == null) return;
    this._seatKey = null;
    this.seatCamera.end();
    this.vehicles?.setLocalView(null);
  }

  _playFrameEvents(events) {
    for (const event of events) {
      if (event.kind === 'shoot') {
        playKillcamShot(event, { audio: this.audio, tracers: this.tracers, rig: this.rig, killer: this.clip.killer });
      } else if (event.kind === 'quarryGrab') {
        this.projectiles.quarryGrab(event, { fromSelf: event.id === this.clip.killer });
        this.audio?.quarryGrab?.(event.block, event.o);
      } else if (event.kind === 'bullet') this.tracers.settleRound?.(event);
      else if (event.kind === 'projectileLaunch') this.projectiles.launch(event,
        { fromSelf: event.type === 'quarry' && event.id === this.clip.killer });
      else if (event.kind === 'projectileUpdate') this.projectiles.updateAuthority(event);
      else if (event.kind === 'projectileStick') this.projectiles.stick(event);
      else if (event.kind === 'projectileExplode') {
        this.projectiles.explode(event);
        const at = [event.x, event.y, event.z];
        if (event.type === 'quarry') {
          if (!event.expired) this.audio?.quarryImpact?.(event.block, at);
        } else this.audio?.explosion?.(at, event.type);
      } else if (event.kind === 'vehicle_destroyed') {
        // The hull's own row turns to a wreck; the replay adds the blast.
        const [x, y, z] = event.pos;
        this.projectiles.explode({ type: 'rocket', x, y: y + 1, z, radius: event.blastRadius || 6 });
        this.audio?.vehicleDestruction?.(event.pos, event.vehicleType);
      } else if (event.kind === 'hit') {
        // The replay looks through the killer's eye: wounds they took would sit on the lens.
        if (event.victim !== this.clip.killer) this.impacts.impact(event);
        this.roster.hit(event.victim, event);
        if (event.w === 'knife') {
          // IRON PICK: the same attack cue per kind and crit/backstab stars as live play.
          const kind = Number.isFinite(event.healthDamage) && event.healthDamage <= 0 ? 'armor'
            : (typeof event.mk === 'string' ? event.mk : 'strong');
          const pos = [event.vx, event.vy, event.vz].every(Number.isFinite) ? [event.vx, event.vy, event.vz] : null;
          this.audio?.meleeHit?.({ kind, pos, local: event.attacker === this.clip.killer });
          this.impacts.meleeHit?.(event, kind);
        }
        if (event.attacker === this.clip.killer && event.victim !== this.clip.killer) this.audio?.hitmark?.(event.hs);
      } else if (event.kind === 'kill') {
        this.roster.death(event.victim, undefined, event);
        if (event.killer === this.clip.killer && event.victim !== this.clip.killer) this.audio?.killConfirm?.(!!event.hs);
      } else if (event.kind === 'blockDamage') this.impacts.chipBlock(event);
      else if (event.kind === 'mine') {
        this.impacts.mine(event);
        this.audio?.mine?.(event.from, event.progress >= 1, [event.x + 0.5, event.y + 0.5, event.z + 0.5]);
        if (event.progress >= 1) this._minedBreak = `${event.x},${event.y},${event.z}`;
      } else if (event.kind === 'block' && event.v === 0 && event.from && !event.quarry) {
        // A pick break already threw its chip shower and break sound.
        const cell = `${event.x},${event.y},${event.z}`;
        if (this._minedBreak === cell) this._minedBreak = null;
        else {
          this.impacts.explodeBlock(event.x, event.y, event.z, event.from);
          this.audio?.impact?.(bulletSurfaceFor(event.from), 0.8, [event.x, event.y, event.z]);
        }
      }
    }
  }

  /** Replayed events, hit marker, effects, bodies and the banner of one replay frame. */
  _playEvents(dt, sample, duration, elapsed) {
    for (const c of sample.terrain || []) {
      if (c.shapeBefore || c.shape) this.impacts.breaks.cellChanged(c.x, c.y, c.z, c.before, c.shapeBefore, c.v, c.shape);
    }
    // Each collapse needs the shape immediately before its own recorded
    // frame, including the opening frame already in the terrain copy.
    for (const frame of sample.eventFrames) {
      this._playFrameEvents(frame.events);
      this.structure?.receive(frame);
    }
    this.structure?.update(dt, sample.time);
    const mark = sample.hitmark;
    this.hitmarker.dataset.kind = mark?.kind || '';
    this.hitmarker.classList.toggle('vb-show', !!mark);
    this.hitmarker.classList.toggle('vb-kill', !!mark?.kill);
    this.hitmarker.classList.toggle('vb-hs', mark?.kind === 'head' || mark?.kind === 'killHead');
    this.tracers.update(dt);
    this.projectiles.update(dt);
    this.impacts.update(dt);
    this.particles?.update(dt, this.camera);
    // Mode bodies that are not player rows (Titanfall minions) join the replay through the presentation.
    const extra = this.presentation?.replayRows?.(sample.npcs) ?? null;
    this.roster.sync(extra?.size ? new Map([...sample.players, ...extra]) : sample.players, dt, this.now());
    this.roster.hideLabels();
    this.timeLabel.textContent = `${Math.max(0, (duration - elapsed) / 1000).toFixed(1)}s`;
    this.progress.style.transform = `scaleX(${Math.min(1, elapsed / duration)})`;
  }

  stop() {
    if (this.active) this.worldview?.setReplayTerrain(null);
    this.clip?.terrain?.release?.();
    this._leaveSeat();
    // The replay hull view stays for the next replay; its hulls go now.
    if (this.vehicles) { try { this.vehicles.sync([], [], null, {}); } catch (error) { console.warn('[vb] killcam vehicles', error); } }
    try { this.presentation?.dispose?.(); } catch (error) { console.warn('[vb] killcam presentation', error); }
    this.presentation = null;
    this.active = false;
    this.pendingAt = null;
    this._minedBreak = null;
    this.history.activeClip = null;
    this.scopeActive = false;
    this.scope.classList.remove('active');
    this.group.visible = false;
    this.root.classList.add('hidden');
    document.body.classList.remove('is-replaying');
    this.roster?.dispose(); this.tracers?.dispose(); this.projectiles?.dispose(); this.rig?.dispose(); this.impacts?.dispose();
    this.structure?.dispose(); this.particles?.dispose();
    this.roster = this.tracers = this.projectiles = this.rig = this.impacts = this.structure = this.particles = null;
    this.hitmarker.classList.remove('vb-show', 'vb-kill', 'vb-hs');
    this.hitmarker.dataset.kind = '';
    this.sample = this.clip = null;
  }

  dispose() {
    this.stop();
    this.vehicles?.dispose();
    this.vehicles = null;
    this.history.clear();
    this.history.terrain = null;
    this.group.removeFromParent();
    this.root.remove();
    document.removeEventListener('keydown', this._onKey);
  }
}
