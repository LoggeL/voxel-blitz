import { matchesBinding, isTypingTarget } from '../keybindings.js';
import * as THREE from '../vendor/three.module.js';
import { isTeamMode } from '../../../shared/modes.js';
import { clearCameraGround } from '../../../shared/raycast.js';

const CAMERA_DISTANCE = 4.6;
const CAMERA_PITCH = -0.24;
const PITCH_LIMIT = 1.2;
const WALL_MARGIN = 0.28;
/** A shorter boom puts the lens inside the target's head and gear. */
const MIN_BOOM = 1.5;
/** Looks from higher up, tried in order while the player's own orbit is that close to the target. */
const BOOM_LIFTS = [-0.75, -1.15];
/** Yaw offsets tried once per new target while the view from behind it is walled in. */
const SEED_OFFSETS = [Math.PI / 4, -Math.PI / 4, Math.PI / 2, -Math.PI / 2, Math.PI * 0.75, -Math.PI * 0.75, Math.PI];
const SEED_ROOM = 2.6;
/** How long the kill cam follows the killer before the spectator rotation takes over. */
export const KILL_CAM_MS = 2600;

function rowId(row) {
  return row?.id == null ? null : String(row.id);
}

function livingCandidates(players, self, mode) {
  const selfId = rowId(self);
  const teamOnly = isTeamMode(mode) && self?.team;
  return (Array.isArray(players) ? players : [])
    .filter((row) => rowId(row) !== selfId && row?.state === 'alive')
    .filter((row) => !teamOnly || row.team === self.team)
    .map((row) => ({
      id: rowId(row),
      name: String(row.name || 'OPERATOR'),
      row,
    }));
}

/** Selects legal living targets and drives a mouse-controlled third-person orbit. */
export class SpectatorCamera {
  constructor({ camera, raycast, now, onPresent } = {}) {
    if (!camera) throw new TypeError('SpectatorCamera requires a camera');
    this.camera = camera;
    this.raycast = typeof raycast === 'function' ? raycast : () => null;
    this.now = typeof now === 'function' ? now : () => performance.now();
    this.onPresent = typeof onPresent === 'function' ? onPresent : () => {};

    this.active = false;
    this.targetId = null;
    this.candidates = [];
    this.killCam = null; // { id, until } - the killer is followed first
    this.mode = 'fun';
    this.phase = 'live';
    this.serverNow = null;
    this.observedAt = 0;
    this.respawnAt = null;
    this.returnAt = null; // Bastion solo emergency return
    this.waiting = false; // Bastion mid-wave joiner
    this._cameraSeeded = false;
    this._fallbackTarget = null;
    this._yaw = 0;
    this._pitch = CAMERA_PITCH;
    this._distance = CAMERA_DISTANCE;
    this._lift = null;
    this._lastPresentationKey = '';
    this._focus = new THREE.Vector3();
    this._direction = new THREE.Vector3();

    this._onKeyDown = (event) => {
      if (!this.active || event.repeat || event.defaultPrevented || isTypingTarget(event.target)) return;
      if (matchesBinding(event, 'spectatePrevious')) {
        event.preventDefault();
        this.cycle(-1);
      } else if (matchesBinding(event, 'spectateNext')) {
        event.preventDefault();
        this.cycle(1);
      }
    };
    document.addEventListener('keydown', this._onKeyDown);
  }

  sync({ self, players, match, serverNow } = {}) {
    const wasActive = this.active;
    this.active = self?.state === 'dead';
    this.mode = match?.mode || 'fun';
    this.phase = match?.phase || 'live';
    this.serverNow = Number.isFinite(serverNow) ? serverNow : null;
    this.observedAt = this.now();
    this.candidates = livingCandidates(players, self, this.mode);
    // Bastion resupplies on the match's own return clock; the row's respawnAt can
    // be pushed later by the kill cam, so the card follows the same value as the HUD.
    this.returnAt = Number.isFinite(match?.bastion?.returnAt) ? match.bastion.returnAt : null;
    this.waiting = !!self?.bastion?.waiting;

    if (!this.active) {
      this.targetId = null;
      this.respawnAt = null;
      this._cameraSeeded = false;
      this._fallbackTarget = null;
      this.killCam = null;
      this._present();
      return;
    }

    // The authoritative deadline is part of the local player's wire row.
    // Null also intentionally covers round-based modes such as S&D.
    this.respawnAt = Number.isFinite(self?.respawnAt) ? self.respawnAt : null;

    if (!wasActive) {
      this._cameraSeeded = false;
    }
    // With nobody alive, keep an orbit at the death position instead of falling
    // back to the local first-person death camera.
    this._fallbackTarget = self;

    const killCam = this.killCam;
    if (killCam && this.observedAt >= killCam.until) this.killCam = null;
    if (this.killCam && this.candidates.some((candidate) => candidate.id === this.killCam.id)) {
      if (this.targetId !== this.killCam.id) {
        this.targetId = this.killCam.id;
        this._cameraSeeded = false;
      }
    } else if (!this.candidates.some((candidate) => candidate.id === this.targetId)) {
      const nextId = this.candidates[0]?.id || null;
      if (this.targetId !== nextId) {
        this.targetId = nextId;
        this._cameraSeeded = false;
      }
    }
    this._present();
  }

  /** Kill cam: follow the killer for `ms` before the normal spectator rotation. */
  focusKiller(killerId, ms = KILL_CAM_MS) {
    const id = killerId == null ? null : String(killerId);
    if (!id) {
      this.killCam = null;
      return false;
    }
    this.killCam = { id, until: this.now() + Math.max(0, Number(ms) || 0) };
    if (this.active && this.candidates.some((candidate) => candidate.id === id)) {
      this.targetId = id;
      this._cameraSeeded = false;
      this._present();
    }
    return true;
  }

  cycle(direction = 1) {
    if (!this.active || this.candidates.length < 2) return false;
    this.killCam = null;
    const current = this.candidates.findIndex((candidate) => candidate.id === this.targetId);
    const next = (Math.max(0, current) + (direction < 0 ? -1 : 1) + this.candidates.length)
      % this.candidates.length;
    this.targetId = this.candidates[next].id;
    this._cameraSeeded = false;
    this._present();
    return true;
  }

  /** Keep the selected third-person target renderable while interpolation catches up. */
  ensureTargetPresent(interpolatedPlayers) {
    const hasPlayers = interpolatedPlayers
      && typeof interpolatedPlayers.get === 'function'
      && typeof interpolatedPlayers.has === 'function';
    if (!this.active || !this.targetId) return hasPlayers ? interpolatedPlayers : null;
    const players = hasPlayers ? interpolatedPlayers : new Map();
    if (players.has(this.targetId)) return players;
    const fallback = this.candidates.find((candidate) => candidate.id === this.targetId)?.row;
    if (!fallback) return players;
    const presented = new Map(players);
    presented.set(this.targetId, fallback);
    return presented;
  }

  update(interpolatedPlayers, dt, look = null) {
    if (!this.active) return false;
    const target = interpolatedPlayers?.get?.(this.targetId)
      || this.candidates.find((candidate) => candidate.id === this.targetId)?.row
      || this._fallbackTarget;
    if (!target || ![target.x, target.y, target.z, target.yaw].every(Number.isFinite)) {
      this._present();
      return false;
    }

    this._focus.set(target.x, target.y + 1.35, target.z);
    if (!this._cameraSeeded) {
      this._yaw = this._openYaw(target.yaw);
      this._pitch = CAMERA_PITCH;
      this._distance = CAMERA_DISTANCE;
      this._lift = null;
    }
    if (Number.isFinite(look?.dx)) this._yaw -= look.dx;
    if (Number.isFinite(look?.dy)) {
      this._pitch = Math.max(-PITCH_LIMIT, Math.min(PITCH_LIMIT, this._pitch - look.dy));
    }
    const yaw = this._yaw;
    let pitch = this._pitch;
    let distance = this._room(yaw, pitch);
    // Walled in: look over the target instead of from inside it. The lift holds until the
    // player's own look has clear room again, so it does not flicker along a wall.
    const needed = this._lift === null ? MIN_BOOM : MIN_BOOM + 0.6;
    this._lift = null;
    if (distance < needed) {
      for (const lift of BOOM_LIFTS) {
        if (lift >= this._pitch) continue;
        const room = this._room(yaw, lift);
        if (room <= distance + 0.25) continue;
        distance = room;
        pitch = this._lift = lift;
        if (room >= MIN_BOOM) break;
      }
    }
    this._boomDirection(yaw, pitch);
    // Snap inward before rendering a wall; ease outward as cover clears. The
    // target already comes from network interpolation, so orbiting stays direct.
    if (!this._cameraSeeded || distance < this._distance) {
      this._distance = distance;
    } else {
      this._distance += (distance - this._distance) * (1 - Math.exp(-Math.max(0, dt) * 9));
    }
    this._cameraSeeded = true;
    this.camera.position.copy(this._focus).addScaledVector(this._direction, this._distance);
    clearCameraGround(this.camera.position, this.raycast);
    this.camera.up.set(0, 1, 0);
    this.camera.lookAt(this._focus);
    this._present();
    return true;
  }

  _boomDirection(yaw, pitch) {
    return this._direction.set(Math.sin(yaw) * Math.cos(pitch), -Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch));
  }

  /** Free boom length from the focus along this orbit, short of the first wall. */
  _room(yaw, pitch) {
    const hit = this.raycast(this._focus, this._boomDirection(yaw, pitch), CAMERA_DISTANCE);
    return hit && Number.isFinite(hit.t) && hit.t < CAMERA_DISTANCE
      ? Math.max(0, hit.t - WALL_MARGIN) : CAMERA_DISTANCE;
  }

  /** Behind the target when that view is open, else the nearest yaw with clearly more room. */
  _openYaw(yaw) {
    let best = yaw, room = this._room(yaw, CAMERA_PITCH);
    for (const offset of SEED_OFFSETS) {
      if (room >= SEED_ROOM) break;
      const next = this._room(yaw + offset, CAMERA_PITCH);
      if (next > room + 0.5) { best = yaw + offset; room = next; }
    }
    return best;
  }

  reset() {
    this.active = false;
    this.targetId = null;
    this.killCam = null;
    this.candidates = [];
    this.respawnAt = null;
    this._cameraSeeded = false;
    this._fallbackTarget = null;
    this._lastPresentationKey = '';
    this._present();
  }

  dispose() {
    document.removeEventListener('keydown', this._onKeyDown);
    this.reset();
    this.camera = null;
    this.raycast = null;
    this.onPresent = null;
  }

  _estimatedServerNow() {
    if (this.serverNow === null) return null;
    return this.serverNow + Math.max(0, this.now() - this.observedAt);
  }

  _respawnText() {
    // TTT's post phase leads into the next round.
    if (this.mode === 'ttt' && this.phase === 'post') return 'ROUND OVER';
    if (this.phase === 'post' && this.mode !== 'snd') return 'MATCH OVER';
    if (this.mode === 'bastion') {
      if (this.waiting) return 'JOINING AT NEXT BREAK';
      const now = this._estimatedServerNow();
      if (this.returnAt === null || now === null) return 'RETURN AT NEXT SUPPLY';
      return `EMERGENCY RETURN IN ${Math.max(0, Math.ceil((this.returnAt - now) / 1000))}s`;
    }
    // Neither round mode respawns mid-round. TTT also undoes a preparation death at the round
    // start (server/modes/ttt.js).
    if (this.mode === 'snd' || this.mode === 'ttt') return this.phase === 'prep' ? 'ROUND STARTING' : 'RESPAWN NEXT ROUND';
    const estimated = this._estimatedServerNow();
    if (estimated === null || this.respawnAt === null) return 'RESPAWNING';
    const seconds = Math.max(0, (this.respawnAt - estimated) / 1000);
    return `RESPAWN IN ${seconds.toFixed(1)}s`;
  }

  _present() {
    const target = this.candidates.find((candidate) => candidate.id === this.targetId) || null;
    const state = {
      active: this.active,
      targetName: target?.name || '',
      hasTarget: !!target,
      killCam: !!(target && this.killCam && this.killCam.id === target.id),
      canCycle: this.candidates.length > 1,
      teamOnly: isTeamMode(this.mode),
      respawnText: this.active ? this._respawnText() : '',
      // Bastion's one solo return: nobody to follow, so the card is the countdown alone.
      soloReturn: this.active && this.mode === 'bastion' && this.phase !== 'post'
        && this.returnAt !== null && !this.waiting && !target,
    };
    const key = Object.values(state).join('|');
    if (key === this._lastPresentationKey) return;
    this._lastPresentationKey = key;
    this.onPresent?.(state);
  }
}
