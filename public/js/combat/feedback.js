// Combat event routing and presentation. Simulation and resource ownership stay
// with the injected player, roster, world, effects, HUD, and audio collaborators.
import * as THREE from '../vendor/three.module.js';
import { DUST_CRATE, MC_WOOL_WHITE, worldDimensions } from '../../../shared/world/client-state.js';
import { raycastVoxels } from '../../../shared/raycast.js';
import { decodeShape, shapeHasMaterial, withShapes } from '../../../shared/world/voxel-shapes.js';
import { bulletSurfaceFor } from '../weapons/effects.js';
import { THROWABLE_NAMES, WEAPON_NAMES } from '../ui/hud-support.js';
import { WEAPONS } from '../../../shared/combatmath.js';
import { GRENADE_TYPE_IDS } from '../../../shared/grenade-rules.js';
import { FLUID_BLOCKS } from '../../../shared/world/blocks.js';
import { closestBulletFlyby, BULLET_FLYBY_COOLDOWN_MS, BULLET_FLYBY_RADIUS } from './bullet-flyby.js';
import { bearingDeg } from '../ui/damage-direction.js';
import { isUnitId } from '../../../shared/invasion/wire.js';
import { HIT_MARK, hitMarkBright, isDefenceWeapon, UNIT_FX } from '../../../shared/invasion/hit-fx.js';
import { unitDisplayName } from '../invasion/unit-names.js';
import { viewport as windowSize } from '../ui/viewport.js';

export { bearingDeg };

/** One-line death recap: weapon, markers, range, and what the killer had left. */
export function deathRecapText({ weapon, headshot, longRange, noScope, distance, killerHp } = {}) {
  const parts = [];
  if (weapon && THROWABLE_NAMES[weapon]) parts.push(THROWABLE_NAMES[weapon]);
  else if (weapon && WEAPON_NAMES[weapon]) parts.push(WEAPON_NAMES[weapon]);
  if (headshot) parts.push('HEADSHOT');
  if (longRange) parts.push('LONG RANGE');
  if (noScope) parts.push('NO-SCOPE');
  if (Number.isFinite(distance)) parts.push(`${Math.round(distance)} M`);
  if (Number.isFinite(killerHp)) parts.push(`KILLER AT ${Math.max(0, Math.round(killerHp))} HP`);
  return parts.join(' · ');
}

const _projVec = new THREE.Vector3();

function validImpact(ev) {
  return !!ev && Number.isFinite(Number(ev.vx)) &&
    Number.isFinite(Number(ev.vy)) && Number.isFinite(Number(ev.vz));
}

function impactPosition(ev) {
  return validImpact(ev) ? [Number(ev.vx), Number(ev.vy), Number(ev.vz)] : null;
}

/**
 * Keep world-anchored combat feedback behind the same voxel cover that hides
 * its impact point. The small end margin prevents the target surface itself
 * from being mistaken for intervening cover.
 */
export function isWorldPointVisible(world, camera, point, endMargin = 0.12) {
  const origin = camera?.position;
  if (!world || typeof world.getBlock !== 'function' || !origin || !Array.isArray(point)) {
    return false;
  }
  const dx = Number(point[0]) - Number(origin.x);
  const dy = Number(point[1]) - Number(origin.y);
  const dz = Number(point[2]) - Number(origin.z);
  const distance = Math.hypot(dx, dy, dz);
  if (!Number.isFinite(distance)) return false;
  if (distance <= endMargin) return true;
  return !raycastVoxels(
    withShapes((x, y, z) => world.getBlock(x, y, z), world),
    Number(origin.x),
    Number(origin.y),
    Number(origin.z),
    dx,
    dy,
    dz,
    distance - endMargin,
  );
}

/** Apply authoritative block deltas before consuming the rest of a snapshot. */
export function applySnapshotBlocks(msg, world) {
  const { sx: SX, sy: SY, sz: SZ } = worldDimensions(world);
  const deltas = Array.isArray(msg?.blocks) ? msg.blocks : [];
  const touched = [];
  for (const d of deltas) {
    const i = d.i | 0;
    if (i < 0 || i >= SX * SZ * SY) continue;
    const v = d.v | 0;
    const x = i % SX;
    const z = ((i / SX) | 0) % SZ;
    const y = (i / (SX * SZ)) | 0;
    // `s` is the cell's shape after the change; none (or a malformed one) means a full block or air.
    let shape = null;
    if (typeof d.s === 'string' && v !== 0) {
      try { shape = decodeShape(d.s); } catch { /* ignored: the cell stays full */ }
      if (!shapeHasMaterial(shape, v)) shape = null;
    }
    if (world.getBlock(x, y, z) === v && (world.shapeAt?.(x, y, z)?.code ?? null) === (shape?.code ?? null)) continue;
    if (world.setCell) world.setCell(x, y, z, v, shape);
    else world.setBlock(x, y, z, v);
    touched.push({ x, y, z, v });
  }

  // NetClient has already applied these persistent health changes. A block
  // can keep its material ID while its silhouette needs to be rebuilt.
  for (const d of Array.isArray(msg?.blockDamage) ? msg.blockDamage : []) {
    if (!d || ![d.x, d.y, d.z].every(Number.isInteger) ||
        d.x < 0 || d.x >= SX || d.y < 0 || d.y >= SY || d.z < 0 || d.z >= SZ) continue;
    touched.push({ x: d.x, y: d.y, z: d.z, v: world.getBlock(d.x, d.y, d.z) });
  }

  if (touched.length && world.applyDeltas) world.applyDeltas(touched);
}

export class CombatFeedback {
  constructor({
    effects,
    sfx,
    hud,
    roster,
    player,
    getMyId,
    getPlayersCache,
    getSelfRow,
    isRunning,
    camera,
    world,
    viewport = windowSize,
    respawnLocal,
    onLocalDeath,
    onLocalMine,
    onLocalMeleeHit,
    onLocalFlinch,
  }) {
    this.effects = effects;
    this.sfx = sfx;
    this.hud = hud;
    this.roster = roster;
    this.player = player;
    this.getMyId = getMyId;
    this.getPlayersCache = getPlayersCache;
    this.getSelfRow = getSelfRow;
    this.isRunning = isRunning;
    this.camera = camera;
    this.world = world;
    this.viewport = viewport;
    this.respawnLocal = respawnLocal;
    this.onLocalDeath = onLocalDeath;
    this.onLocalMine = onLocalMine;
    this.onLocalMeleeHit = onLocalMeleeHit;
    this.onLocalFlinch = onLocalFlinch;

    this._disposed = false;
    this._presentedDeaths = new WeakSet();
    this._minedBreak = null;
    this._lastBulletFlybyAt = -Infinity;
    this._lookDirection = new THREE.Vector3();
  }

  /**
   * Melee hit presentation. Kind is the server's `mk` (strong|crit|knockback|
   * backstab); a swing fully absorbed by armor (no health damage) is 'armor'.
   */
  meleeHit(ev, myId = this.getMyId(), localVictim = ev.victim === myId) {
    const armor = Number.isFinite(ev.healthDamage) && ev.healthDamage <= 0;
    const kind = armor ? 'armor' : (typeof ev.mk === 'string' ? ev.mk : 'strong');
    const local = ev.attacker === myId || localVictim;
    this.sfx.meleeHit?.({ kind, pos: impactPosition(ev), local });
    if (!localVictim) this.effects.impacts?.meleeHit?.(ev, kind);   // never in the victim's own eyes
    if (ev.attacker === myId) this.onLocalMeleeHit?.(ev);
    return kind;
  }

  /** Crack and flinch for a remote round's resolved `paths` passing the listener. */
  bulletFlyby(ev, myId) {
    if (!this.player?.alive || ev.hitVictims?.includes(myId)) return;
    const now = performance.now();
    const pass = closestBulletFlyby(ev.paths, this.camera?.position);
    if (!pass || now - this._lastBulletFlybyAt < BULLET_FLYBY_COOLDOWN_MS ||
        !isWorldPointVisible(this.world, this.camera, pass.pos)) return;
    this._lastBulletFlybyAt = now;
    this.sfx.bulletWhiz(pass.volume, { pos: pass.pos });
    // Grazing fire startles the hold and flickers the danger edge toward
    // the pass. Burns no panic itself; the server owns suppression gain.
    const proximity = Math.max(0, Math.min(1, 1 - pass.distance / BULLET_FLYBY_RADIUS));
    const angleDeg = bearingDeg(this.camera?.position, this.player?.view?.yaw,
      { x: pass.pos[0], z: pass.pos[2] });
    this.hud?.setPainImpulse?.(angleDeg == null
      ? 0.14 + 0.2 * proximity
      : { intensity: 0.14 + 0.2 * proximity, angleDeg });
    this.onLocalFlinch?.(0.35 + 0.65 * proximity);
  }

  handleEvent(ev) {
    if (this._disposed || !this.isRunning()) return;

    const myId = this.getMyId();
    // A completed mine is immediately followed by its authoritative block
    // mutation. Its contact already includes debris; consume only that pair.
    const minedBreak = this._minedBreak;
    this._minedBreak = null;
    switch (ev.kind) {
      case 'powerup': {
        if (ev.id === myId) {
          this.hud.powerup(ev);
          this.sfx.fieldCue?.('powerup', null, { type: ev.type });
        }
        break;
      }
      case 'ammo_pouch': {
        // Conquest ammo pouch of the fallen: the pouch rustle and mag clack, and a short '+1 MAG' toast.
        if (String(ev.id) === String(myId)) {
          this.sfx.fieldCue?.('pouch');
          this.hud.powerup?.({ type: 'ammo', label: '+1 MAG' });
        }
        break;
      }
      case 'shoot': {
        if (ev.chaosArc) { this.effects.railBeams?.shoot(ev); break; }
        // Extra Chaos jets are authoritative and have no local prediction.
        if (ev.chaosFlame) { this.effects.shoot(ev); break; }
        const local = ev.id === myId;
        // Mounted vehicle weapons: VehicleFx owns the muzzle, tracer, impact
        // and report at the mount anchor. Only the listener's flyby stays here.
        const mounted = ev.vehicleId != null;
        // A seated passenger's personal weapon has no local prediction (the
        // vehicle camera replaces the viewmodel), so it presents like a remote shot.
        const unpredicted = local && !mounted && this.getSelfRow?.()?.vehicleId != null;
        if (local && !mounted && !unpredicted) this.effects.confirmShot?.(ev);
        if (unpredicted || (!local && !mounted)) {
          if (!local && ev.w === 'knife') this.roster?.swingPickaxe?.(ev.id);
          this.effects.shoot(ev);
          this.sfx.fire(ev.w, ev.w === 'quarry' ? { pos: ev.o, charge: ev.charge, block: ev.block }
            : !local && ev.w === 'flamethrower' ? { pos: ev.o, shooterId: ev.id }
              : { pos: ev.o, rounds: ev.paths?.length, ...(Number.isFinite(ev.charge) ? { charge: ev.charge } : {}) });
        }
        if (!local) {
          const definition = WEAPONS[ev.w];
          // Flying rounds have no path yet: their flyby comes with the `bullet` event.
          if (definition && !definition.flame && !definition.projectile && definition.mode !== 'melee') {
            this.bulletFlyby(ev, myId);
          }
        }
        break;
      }
      case 'quarryGrab': {
        this.effects.quarryGrab?.(ev, { fromSelf: ev.id === myId });
        this.sfx.quarryGrab?.(ev.block, ev.o);
        break;
      }
      case 'bullet': {
        // A flying sniper round settled: its streak ends where authority stopped
        // it, and the arc it flew decides the flyby crack for everyone it passed.
        this.effects.settleRound?.(ev, { local: ev.id === myId });
        if (ev.id !== myId) this.bulletFlyby(ev, myId);
        break;
      }
      case 'hit': {
        const localVictim = ev.victim === myId;
        // Invasion units are machines and not player rows: sparks and a metal ring, no body, blood or voice.
        const unitVictim = isUnitId(ev.victim);
        if (unitVictim) this.unitImpact(ev);
        else if (!localVictim) {
          const victimRow = this.getPlayersCache().find((row) => row.id === ev.victim);
          const lethal = ev.lethal ?? (victimRow?.state === 'dead' ||
            (Number.isFinite(victimRow?.hp) && victimRow.hp <= 0));
          this.roster.hit(ev.victim, ev);
          // Bastion vehicles are player rows too: their armour rings instead of bleeding.
          const vehicle = !!victimRow?.npcVehicle;
          const wound = Number.isFinite(ev.healthDamage) ? ev.healthDamage : ev.dmg;
          const pos = impactPosition(ev) ?? (victimRow && [victimRow.x, victimRow.y, victimRow.z].every(Number.isFinite)
            ? [victimRow.x, victimRow.y, victimRow.z] : null);
          // A legacy event without a position must not sound inside the listener's head.
          if (vehicle || wound <= 0) {
            if (pos && (vehicle || ev.w !== 'knife')) {
              const amount = Number(ev.dmg) || 0;
              const gain = vehicle ? Math.min(1, amount / 40 + .35) : Math.min(.35, amount / 80);
              this.sfx.impact('metal', gain, { pos, armor: true });
            }
          } else {
            if (!lethal) this.effects.gore(ev, { lethal: false });
            if (pos) this.sfx.pain({ damage: wound, victim: ev.victim, headshot: ev.hs, lethal, pos, local: false });
          }
        }
        // World impact effects sit on the body; the victim's own body is inches from the eye.
        if (!localVictim && !unitVictim) this.effects.impact(ev);
        // A RIPTIDE cut: steel slice, with the ring on a headshot.
        if (ev.w === 'glaive') this.sfx.glaiveCue?.('slice', { pos: impactPosition(ev), head: !!ev.hs });
        // An IRON PICK hit: attack cue per kind, crit stars and the wrist rebound.
        const meleeKind = ev.w === 'knife' ? this.meleeHit(ev, myId, localVictim) : null;
        // `sf`: a defence structure of ours did it (Invasion): no confirmation, as for a shot of our own.
        if (ev.attacker === myId && !localVictim && !ev.sf) {
          const visible = this.isImpactVisible(ev);
          if (visible) {
            // A defence's shot is credited to its builder, but it is not the builder's own.
            const own = !(unitVictim && isDefenceWeapon(ev.w));
            if (own) this.hud.hitmark(HIT_MARK[ev.uf] ?? (ev.hs ? 'head' : 'body'));
            if (own && ev.uf !== UNIT_FX.BLOCK) this.sfx.hitmark(ev.hs || hitMarkBright(ev.uf));
            if (meleeKind) this.hud.gameplay?.meleeHitmark?.(meleeKind);
          }
          this.spawnDamageNumber(ev, visible);
        }
        if (localVictim && this.player.alive) this.applyLocalHit(ev);
        // A bubble pop soaked us: predict the authoritative slow instead of rubber-banding.
        if (localVictim && ev.soak > 0) {
          this.player.soak?.(ev.soak);
          this.hud?.soak?.(ev.soak);
        }
        break;
      }
      case 'body_identified': {
        this.hud.bodyIdentified(ev);
        break;
      }
      case 'kill': {
        this.hud.killfeed(ev);
        if (ev.victim === myId) {
          this.localDeath(ev.killer, { headshot: ev.hs, event: ev });
        } else {
          if (!isUnitId(ev.victim)) this.roster.death(ev.victim, undefined, ev);
          // Defence structures (`sf`, set by the server, or a known defence weapon) never confirm a kill to their builder.
          if (ev.killer === myId && !ev.sf && !(isUnitId(ev.victim) && isDefenceWeapon(ev.w))) {
            // Kill confirmation outranks the body/head mark of the lethal hit.
            this.hud.hitmark(ev.hs ? 'killHead' : 'kill');
            if (!this.sfx.playCosmetic?.(this.getSelfRow()?.cosmetics?.sound, 'kill')) this.sfx.killConfirm?.(!!ev.hs);
            if (this.player?.alive && ev.announcer) this.sfx.announceKill?.(ev.announcer);
          }
        }
        break;
      }
      case 'mine': {
        if (ev.id === this.getMyId()) this.onLocalMine?.(ev);
        this.effects.impacts.mine(ev);
        this.sfx.mine(ev.from, ev.progress >= 1, [ev.x + 0.5, ev.y + 0.5, ev.z + 0.5]);
        if (ev.progress >= 1) this._minedBreak = { x: ev.x, y: ev.y, z: ev.z };
        break;
      }
      case 'blockDamage': {
        this.effects.impacts.chipBlock(ev);
        break;
      }
      case 'block': {
        const nextType = ev.v | 0;
        const fromType = ev.from | 0;
        // Effects only. The cell arrived with its snapshot's delta; writing it again
        // here, on the delayed event clock, would undo a newer one (rubble that
        // landed in the broken cell in the same tick).
        // QUARRY removal has a dedicated retrieval effect and material cue.
        if (nextType === 0 && fromType !== 0 && !ev.quarry) {
          // A pick break already threw its block-chip shower and break sound.
          if (!minedBreak || minedBreak.x !== ev.x || minedBreak.y !== ev.y || minedBreak.z !== ev.z) {
            this.effects.explodeBlock(ev.x, ev.y, ev.z, fromType);
            this.sfx.impact(this.blockSound(fromType), 0.8, [ev.x, ev.y, ev.z]);
          }
        }
        break;
      }
      case 'projectileLaunch': {
        const fromSelf = ev.id === myId;
        this.effects.projectileLaunch(ev, { fromSelf });
        if (!fromSelf && GRENADE_TYPE_IDS.includes(ev.type)) {
          // The local hand release already played its predicted throw cue.
          this.sfx.grenadeThrow(Number.isFinite(ev.charge) ? ev.charge : 0.5, { pos: ev.o });
        }
        break;
      }
      case 'projectileUpdate': {
        this.effects.projectiles?.updateAuthority(ev);
        break;
      }
      case 'projectileStick': {
        this.effects.projectiles?.stick(ev);
        break;
      }
      case 'projectileExplode': {
        if (ev.type === 'quarry') {
          this.effects.projectileExplode(ev, { fromSelf: ev.id === myId });
          if (!ev.expired) this.sfx.quarryImpact?.(ev.block, [ev.x, ev.y, ev.z]);
          break;
        }
        if (ev.type === 'glaive') {
          // RIPTIDE discs end without a blast: catch, embed or fizzle. The owner hears
          // their own catch in the head, at the hand, not at the chest point.
          const own = ev.id === myId;
          this.effects.projectileExplode(ev, { fromSelf: own });
          this.sfx.explosion(own && ev.caught ? null : [ev.x, ev.y, ev.z], 'glaive',
            { id: ev.pid, caught: !!ev.caught, embedded: ev.reason === 'embed' });
          break;
        }
        this.effects.projectileExplode(ev);
        this.sfx.explosion([ev.x, ev.y, ev.z], ev.type, { radius: ev.radius, vehicleWeapon: ev.vehicleWeapon ?? null,
          fluid: this.isFluidAt(ev.x, ev.y, ev.z) });
        break;
      }
      case 'recon_gadget':
        // A laid Recon SPAWN BEACON chirps where it stands (a sensor pings on its settle blast).
        if (ev.gadget === 'beacon' && ev.state === 'placed' && Array.isArray(ev.pos)) this.sfx.reconGadget?.(ev.pos, 'beacon');
        break;
      case 'supply_crate': {
        const at = Array.isArray(ev.pos) && ev.pos.every(Number.isFinite) ? ev.pos : null;
        // A crate set down or moved thuds where it stands; a refused one blips for its owner only.
        if (at && (ev.state === 'placed' || ev.state === 'moved')) this.sfx.fieldCue?.('crate_placed', at, { medical: ev.crate === 'medcrate' });
        else if (ev.state === 'refused' && String(ev.owner) === String(myId)) this.sfx.fieldCue?.('refused');
        // A destroyed supply crate bursts into a puff of its own colour (olive crate wood, the white medical box).
        else if (ev.state === 'destroyed' && at) {
          this.sfx.fieldCue?.('crate_destroyed', at);
          this.effects.explodeBlock?.(Math.floor(at[0]), Math.floor(at[1]), Math.floor(at[2]), ev.crate === 'medcrate' ? MC_WOOL_WHITE : DUST_CRATE);
        }
        break;
      }
      case 'glaiveStock': {
        // One owner's embedded RIPTIDE discs and fabrication queue.
        const own = ev.id === myId;
        this.effects.glaiveStock?.(ev, { own });
        if (own && ev.restored) this.sfx.glaiveCue?.(ev.restored === 'pickup' ? 'pickup' : 'fabricated');
        // A newly queued fabrication starts the launcher's fabricate hum.
        const fabs = Array.isArray(ev.fab) ? ev.fab.length : 0;
        if (own && fabs > (this._ownGlaiveFabs || 0)) this.sfx.glaiveCue?.('fabricate');
        if (own) this._ownGlaiveFabs = fabs;
        break;
      }
      case 'respawn': {
        if (ev.id === myId) {
          // Round resets can respawn an already living player.
          this.sfx.stopAnnouncer?.();
          const selfRow = this.getSelfRow();
          const hp = selfRow?.hp;
          if (!this.player.alive && selfRow?.state === 'alive' &&
              Number.isFinite(hp) && hp > 0) {
            const transition = this.respawnLocal(selfRow);
            if (transition) this.presentLocalRespawn();
          }
        } else {
          this.roster.respawn(ev.id, ev);
        }
        break;
      }
      case 'die': {
        if (ev.id === myId) this.localDeath(null, { event: ev });
        else if (!isUnitId(ev.id)) this.roster.death(ev.id, undefined, ev);
        break;
      }
    }
  }

  unitImpact(ev) {
    const pos = impactPosition(ev);
    if (!pos) return;
    // Weak-point and plating hits (`ev.uf`) are drawn by invasion/fx/weakpoints.js.
    if (!ev.uf) this.effects.impacts?.spawnParticles(pos[0], pos[1], pos[2], ev.hs ? 9 : 5, ev.hs ? 0xff7a1c : 0xffc061,
      { speed: 6, gravity: 18, size: 0.9, life: 0.32, sparks: true });
    // A blocked shot is voiced by invasion/audio.js; the plate under it only rings faintly.
    this.sfx.impact('metal', ev.uf === UNIT_FX.BLOCK ? 0.14 : Math.min(1, (Number(ev.dmg) || 0) / 60 + 0.35), { pos, armor: true });
  }

  blockSound(type) {
    return bulletSurfaceFor(type);
  }

  /** A blast over water (the block at or just under the burst is a fluid). */
  isFluidAt(x, y, z) {
    if (typeof this.world?.getBlock !== 'function' || ![x, y, z].every(Number.isFinite)) return false;
    const bx = Math.floor(x), bz = Math.floor(z);
    for (let dy = 0; dy <= 1; dy++) {
      if (FLUID_BLOCKS.has(this.world.getBlock(bx, Math.floor(y) - dy, bz))) return true;
    }
    return false;
  }

  isImpactVisible(ev) {
    const point = impactPosition(ev);
    return !!point && isWorldPointVisible(this.world, this.camera, point);
  }

  spawnDamageNumber(ev, impactVisible = this.isImpactVisible(ev)) {
    if (!validImpact(ev) || !this.camera) return;
    const v = _projVec.set(Number(ev.vx), Number(ev.vy), Number(ev.vz)).project(this.camera);
    const behind = v.z > 1;
    const x = (v.x * 0.5 + 0.5) * this.viewport.innerWidth;
    const y = (-v.y * 0.5 + 0.5) * this.viewport.innerHeight;
    const visible = !behind && impactVisible;
    this.hud.spawnDamage(ev.dmg, x, y, !!visible, ev.uf || ev.hs, ev.victim ?? null);
  }

  /**
   * World point { x, z } a hit came from, or null when it has no direction. The
   * server's `from` wins (blast centre, shooter at the hit; null: fire, falls);
   * without it the shooter's row stands in.
   */
  damageSource(ev) {
    if (ev?.from === null) return null;
    let from = null;
    if (Array.isArray(ev?.from)) from = { x: ev.from[0], z: ev.from[1] };
    else if (ev?.attacker && ev.attacker !== ev.victim) {
      from = this.getPlayersCache().find((row) => row.id === ev.attacker);
    }
    return from && Number.isFinite(from.x) && Number.isFinite(from.z) ? { x: from.x, z: from.z } : null;
  }

  /** Own position and view yaw right now; seated, the seat's camera looks where the view yaw does not. */
  viewPose() {
    const self = this.getSelfRow?.();
    const seated = self?.vehicleId != null;
    const at = seated ? self : this.player?.pos;
    if (!at) return null;
    let yaw = this.player?.view?.yaw;
    const look = seated ? this.camera?.getWorldDirection?.(this._lookDirection) : null;
    if (look && Math.hypot(look.x, look.z) > 0.05) yaw = Math.atan2(-look.x, -look.z);
    return { x: at.x, z: at.z, yaw };
  }

  applyLocalHit(ev) {
    if (this._disposed) return false;
    const hit = this.player.applyHit(ev);
    if (!hit) return false;

    const source = this.damageSource(ev);
    const pose = source ? this.viewPose() : null;
    const angleDeg = pose ? bearingDeg(pose, pose.yaw, source) : null;
    const healthDamage = Number.isFinite(hit.healthDamage) ? hit.healthDamage : hit.damage;
    // Own wounds are HUD blood at the screen edges, never world gore at the eye;
    // an armor-only hit stings without blood.
    this.hud.setPainImpulse({ intensity: hit.painImpulse, wound: healthDamage, headshot: !!ev.hs,
      ...(angleDeg == null ? { undirected: true } : { angleDeg }) });
    if (angleDeg != null && hit.damage > 0) {
      this.hud.showDamageDirection?.({ ...source, key: String(ev.attacker || ''), damage: hit.damage,
        armor: healthDamage <= 0, headshot: !!ev.hs }, () => this.viewPose());
    }
    // An IRON PICK hit was already voiced by its attack cue (meleeHit).
    const voiced = ev.w === 'knife';
    if (healthDamage > 0) {
      if (!voiced) this.sfx.impact('flesh', Math.min(0.5, healthDamage / 60), null);
      // The following kill event owns the fatal vocal.
      if (!ev.lethal) this.sfx.pain({
        damage: healthDamage,
        headshot: ev.hs,
        lethal: false,
        pos: impactPosition(ev),
        local: true,
      });
    } else if (!voiced) {
      this.sfx.impact('metal', Math.min(0.35, hit.damage / 80), null);
    }
    return true;
  }

  localDeath(killerId, context = null) {
    if (this._disposed) return false;
    const transition = this.player.die(killerId, {
      impact: context?.impact || null,
      damageEvent: context?.event || null,
      headshot: !!context?.headshot,
      id: this.getMyId(),
    });
    if (!transition) return false;

    return this.presentLocalDeath(killerId, transition, context?.event || null);
  }

  presentLocalDeath(killerId, transition, event = null) {
    if (this._disposed || !transition || typeof transition !== 'object' ||
        this._presentedDeaths.has(transition)) {
      return false;
    }
    this._presentedDeaths.add(transition);
    this.sfx.stopAnnouncer?.();
    this.onLocalDeath(transition, killerId || null, event);

    const headshot = !!transition.headshot;
    this.hud.setPainImpulse(1);
    this.hud.setDeathBrutality(headshot ? 1 : 0.82);
    // No world gore for the own death either: the death view starts at the wound,
    // so any burst there fills the screen. Others see this death on their own clients.
    this.sfx.deathSelf({ headshot });
    const killer = killerId && killerId !== this.getMyId() ? this.getPlayersCache().find(row => row.id === killerId) : null;
    const cosmetics = killerId && killerId !== this.getMyId() ? event?.cosmetics || killer?.cosmetics : null;
    this.sfx.stopCosmetics?.('kill');
    this.sfx.stopCosmetics?.('death');
    this.sfx.playCosmetic?.(cosmetics?.sound, 'death');
    this.hud.setDead(true, killerId ? this.nameOf(killerId) : '', this.deathRecap(killerId, event, headshot), cosmetics, event?.ktype ?? null);
    return true;
  }

  deathRecap(killerId, event, headshot) {
    const killer = killerId ? this.getPlayersCache().find((row) => row.id === killerId) : null;
    const pos = this.player?.pos;
    // The server's shot length (ricochet legs included) decides LONG RANGE, so it
    // is the range shown; kills without a ray fall back to the 3D row distance.
    const distance = Number.isFinite(event?.dist) ? event.dist
      : killer && pos && [killer.x, killer.y, killer.z, pos.x, pos.y, pos.z].every(Number.isFinite)
        ? Math.hypot(killer.x - pos.x, killer.y - pos.y, killer.z - pos.z)
        : NaN;
    return deathRecapText({
      weapon: event?.w || null,
      headshot: !!(event?.hs ?? headshot),
      longRange: !!event?.lr,
      noScope: !!event?.ns,
      distance,
      killerHp: killer && killer.id !== this.getMyId() ? killer.hp : NaN,
    });
  }

  presentLocalRespawn() {
    if (this._disposed) return;
    this.sfx.stopAnnouncer?.();
    this.sfx.stopCosmetics?.('kill');
    this.sfx.stopCosmetics?.('death');
    this._presentedDeaths = new WeakSet();
    this.hud.setPainImpulse(0);
    this.hud.setDeathBrutality(0);
    this.hud.setDead(false, '');
  }

  nameOf(id) {
    const player = this.getPlayersCache().find((row) => row.id === id);
    return player ? player.name : unitDisplayName(id) ?? id;
  }

  dispose() {
    if (this._disposed) return;
    this._disposed = true;
    this.sfx.stopAnnouncer?.();
    this.sfx.stopFlames?.();
    this._presentedDeaths = new WeakSet();
    this.effects = null;
    this.sfx = null;
    this.hud = null;
    this.roster = null;
    this.player = null;
    this.camera = null;
    this.world = null;
    this.viewport = null;
    this.getMyId = null;
    this.getPlayersCache = null;
    this.getSelfRow = null;
    this.isRunning = null;
    this.respawnLocal = null;
    this.onLocalDeath = null;
    this.onLocalMine = null;
    this.onLocalMeleeHit = null;
    this.onLocalFlinch = null;
  }
}
