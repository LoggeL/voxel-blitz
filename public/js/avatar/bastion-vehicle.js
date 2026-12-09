import * as THREE from '../vendor/three.module.js';
import { BASTION_ENEMIES } from '../../../shared/bastion.js';
import { WALKER_LEGS, WALKER_GAIT } from '../../../shared/bastion-hulls.js';
import { disposeObjectTree } from '../engine/dispose.js';
import { prepareCharacterTree } from '../engine/character-light.js';
import { createVehicleMaterial, instancedVehicleMaterial, setVehicleMaterialState } from '../vehicles/voxel-model/material.js';
import { vehicleModel } from './bastion-vehicle-models.js';

// Vehicle presenter for Bastion rows with `npcVehicle:true`. Returns the avatar
// duck-type avatar-roster.js expects (group, head, torso, tag, hpSpr, material
// lists, limbStates) so the roster keeps position, opacity, hit flash, hp bar and
// the corpse pool, and skips the humanoid pose paths for `avatar.vehicle`.
// Bodies are metres with the origin at ground contact; forward is local -Z.
// Wheels, walker legs, gun pitch, damage states (hp thirds) and the wreck are
// presentation of the authoritative row; hit volumes live in shared/bastion-hulls.js.
const SIGNAL = Object.freeze({ charging: 0xff5500, cooldown: 0x174052, ram: 0xffb020, deploy: 0xffb020, firing: 0xff8a1e });
const DEATH_SECONDS = 0.7;
/** Hp fraction at which armour panels break off, and the scorch of each state. */
export const VEHICLE_DAMAGE_STAGES = Object.freeze([0.66, 0.33]);
const SOOT = [0, 0.2, 0.34];

function sprite(resources, width, height) {
  const canvas = typeof document !== 'undefined' ? document.createElement('canvas') : null;
  let ctx = null, texture = null;
  if (canvas) { canvas.width = 256; canvas.height = 64; ctx = canvas.getContext('2d'); texture = new THREE.CanvasTexture(canvas); resources.push(texture); }
  const material = new THREE.SpriteMaterial({ map: texture, transparent: true, depthTest: true }); resources.push(material);
  const spr = new THREE.Sprite(material); spr.scale.set(width, height, 1);
  return { sprite: spr, ctx, texture };
}

/** Hull paint material: the shared vehicle program, transparent so wrecks can fade. */
function hullMaterial(name) {
  const material = createVehicleMaterial({ name });
  material.transparent = true;
  return material;
}

function instanced(geometry, material, count, center, radius) {
  const mesh = new THREE.InstancedMesh(geometry, material, count);
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  // Instances move every frame: a fixed envelope keeps frustum culling stable.
  mesh.boundingSphere = new THREE.Sphere(new THREE.Vector3(...center), radius);
  return mesh;
}

const v1 = new THREE.Vector3(), v2 = new THREE.Vector3(), v3 = new THREE.Vector3(), v4 = new THREE.Vector3();
const vx = new THREE.Vector3(), vy = new THREE.Vector3(), vz = new THREE.Vector3();
const m1 = new THREE.Matrix4(), m2 = new THREE.Matrix4();
const WORLD_Z = new THREE.Vector3(0, 0, 1);
const wheelEuler = new THREE.Euler(0, 0, 0, 'YXZ');

/** Instance matrix of a limb segment built along -Y from `from` towards `to` (hit-box basis). */
function aimSegment(mesh, index, from, to) {
  vy.subVectors(from, to).normalize();
  vz.copy(WORLD_Z).addScaledVector(vy, -vy.z).normalize();
  vx.crossVectors(vy, vz);
  mesh.setMatrixAt(index, m1.makeBasis(vx, vy, vz).setPosition(from));
}

/**
 * Pose the walker legs: feet cycle on the ground plane, hips follow the hull
 * (which sags as a wreck), knees solve outward like the rest pose.
 */
function poseLegs(legs, hull, distance, gait) {
  hull.updateMatrix();
  const { stride, lift } = WALKER_GAIT, cycle = stride * 4;
  for (let i = 0; i < WALKER_LEGS.length; i++) {
    const leg = WALKER_LEGS[i];
    const hip = v1.set(...leg.hip).applyMatrix4(hull.matrix);
    let phase = (distance / cycle + leg.phase) % 1;
    if (phase < 0) phase += 1;
    // Stance drags back with the ground speed; swing lifts and reaches forward.
    const swing = phase >= 0.5;
    const z = swing ? stride - 4 * stride * (phase - 0.5) : -stride + 4 * stride * phase;
    const y = swing ? Math.sin((phase - 0.5) * 2 * Math.PI) * lift : 0;
    const foot = v2.set(leg.ankle[0], leg.ankle[1] + y * gait, leg.ankle[2] + z * gait);
    const dir = v3.subVectors(foot, hip);
    const full = legs.upperLength + legs.lowerLength;
    const span = Math.max(Math.abs(legs.upperLength - legs.lowerLength) + 0.01, Math.min(full - 0.002, dir.length()));
    dir.normalize();
    const along = (legs.upperLength ** 2 - legs.lowerLength ** 2 + span * span) / (2 * span);
    const out = Math.sqrt(Math.max(0, legs.upperLength ** 2 - along * along));
    const knee = v4.set(leg.knee[0] - leg.hip[0], leg.knee[1] - leg.hip[1], leg.knee[2] - leg.hip[2]);
    knee.addScaledVector(dir, -knee.dot(dir)).normalize().multiplyScalar(out).addScaledVector(dir, along).add(hip);
    aimSegment(legs.upperMesh, i, hip, knee);
    aimSegment(legs.lowerMesh, i, knee, foot);
    legs.footMesh.setMatrixAt(i, m2.makeTranslation(foot.x, foot.y, foot.z));
  }
  legs.upperMesh.instanceMatrix.needsUpdate = true;
  legs.lowerMesh.instanceMatrix.needsUpdate = true;
  legs.footMesh.instanceMatrix.needsUpdate = true;
}

function poseWheels(wheels, angle, steer) {
  for (let i = 0; i < wheels.positions.length; i++) {
    const [x, y, z, front] = wheels.positions[i];
    wheelEuler.set(angle, front ? steer : 0, 0);
    wheels.mesh.setMatrixAt(i, m1.makeRotationFromEuler(wheelEuler).setPosition(x, y, z));
  }
  wheels.mesh.instanceMatrix.needsUpdate = true;
}

export function makeVehicleAvatar(id, kind) {
  const profile = BASTION_ENEMIES[kind] ?? BASTION_ENEMIES.buggy;
  const model = vehicleModel(kind);
  const group = new THREE.Group(), hull = new THREE.Group(); group.add(hull);
  const resources = [];
  const body = hullMaterial('bastion-hull'), signal = hullMaterial('bastion-signal'), glow = hullMaterial('bastion-glow');
  const bodyInstanced = instancedVehicleMaterial(body);
  const mesh = (parent, geometry, material, name) => {
    const m = new THREE.Mesh(geometry, material); m.name = name; parent.add(m); return m;
  };
  const torso = mesh(hull, model.hull, body, `${kind}_hull`);
  const panels = model.panels.map((geometry, i) => mesh(hull, geometry, body, `${kind}_panel${i + 1}`));
  mesh(hull, model.signal, signal, `${kind}_signal`);
  if (model.glow) mesh(hull, model.glow, glow, `${kind}_glow`);
  const pivot = new THREE.Group(); pivot.position.set(...model.turret.pivot); hull.add(pivot);
  mesh(pivot, model.turret.geometry, body, `${kind}_gun`);
  const muzzle = new THREE.Object3D(); muzzle.position.set(...model.turret.muzzle); pivot.add(muzzle);
  let wheels = null, legs = null;
  if (model.wheels) {
    wheels = { ...model.wheels, mesh: instanced(model.wheels.geometry, bodyInstanced, model.wheels.positions.length, [0, 0.6, 0], 2.4) };
    wheels.mesh.name = `${kind}_wheels`; hull.add(wheels.mesh);
    poseWheels(wheels, 0, 0);
  }
  if (model.legs) {
    // The legs hang in the group frame: feet stay on the ground while the hull sags.
    legs = { ...model.legs,
      upperMesh: instanced(model.legs.upper, bodyInstanced, 4, [0, 1.6, 0], 3),
      lowerMesh: instanced(model.legs.lower, bodyInstanced, 4, [0, 1.0, 0], 3),
      footMesh: instanced(model.legs.foot, bodyInstanced, 4, [0, 0.4, 0], 3) };
    for (const [key, part] of [['thighs', legs.upperMesh], ['shins', legs.lowerMesh], ['feet', legs.footMesh]]) {
      part.name = `${kind}_${key}`; group.add(part);
    }
    poseLegs(legs, hull, 0, 0);
  }
  const head = new THREE.Object3D(); head.position.y = model.top * 0.85; group.add(head);
  const tagRes = sprite(resources, 1.6, 0.4); tagRes.sprite.position.set(0, model.top + 0.6, 0); group.add(tagRes.sprite);
  if (tagRes.ctx) {
    const c = tagRes.ctx; c.fillStyle = 'rgba(8,10,14,.55)'; c.fillRect(16, 8, 224, 48);
    c.font = 'bold 28px Rajdhani, Arial Narrow, sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.lineWidth = 3; c.strokeStyle = '#000'; c.strokeText(profile.name ?? String(kind).toUpperCase(), 128, 33);
    c.fillStyle = '#fff'; c.fillText(profile.name ?? String(kind).toUpperCase(), 128, 33);
  }
  const hpRes = sprite(resources, 1.2, 0.3); hpRes.sprite.position.set(0, model.top + 0.33, 0); group.add(hpRes.sprite);

  const empty = () => new THREE.Object3D();
  const world = new THREE.Vector3(), muzzleOut = new THREE.Vector3();
  const state = { stage: 0, distance: 0, gait: 0, speed: 0, wheelAngle: 0, steer: 0, posedSteer: 0, yaw: null,
    time: (id.length * 0.37) % 1, smokeAt: 0, fireAt: 0, sparkAt: 0, wreckAt: 0, fireIndex: 0 };

  /** Particle burst at a hull-frame point, following the current pose. */
  function emit(effect, point, params) {
    if (!avatar.fx) return;
    hull.updateWorldMatrix(true, false);
    world.set(point[0], point[1], point[2]).applyMatrix4(hull.matrixWorld);
    avatar.fx.emit(effect, [world.x, world.y, world.z], params);
  }

  function setStage(stage, frac, burst = true) {
    if (burst && stage > state.stage) {
      // Panels shear off in a burst of paint chips and sparks.
      for (let i = state.stage; i < stage; i++) {
        const sphere = panels[i]?.geometry.boundingSphere;
        const at = sphere ? [sphere.center.x, sphere.center.y, sphere.center.z] : [0, model.top * 0.6, 0];
        emit('debris', at, { count: 14, scale: 1.4 });
        emit('spark', at, { count: 10 });
      }
    }
    state.stage = stage;
    panels.forEach((panel, i) => { panel.visible = stage <= i; });
    setVehicleMaterialState(body, { soot: SOOT[stage] + (stage ? (1 - frac) * 0.1 : 0), lamps: 1, burn: 0 });
  }

  function damageEffects(step) {
    if (!state.stage || !avatar.fx) return;
    const heavy = state.stage > 1;
    state.smokeAt -= step; state.fireAt -= step; state.sparkAt -= step;
    if (state.smokeAt <= 0) {
      state.smokeAt = heavy ? 0.16 : 0.3;
      emit('smoke', model.vents[0], { count: 1, scale: heavy ? 0.75 : 0.5, alpha: heavy ? 0.9 : 0.6, life: 0.8 });
    }
    if (heavy && state.fireAt <= 0) {
      state.fireAt = 0.11;
      emit('fire', model.fires[state.fireIndex++ % model.fires.length], { count: 1, scale: 0.55 });
    }
    if (heavy && state.sparkAt <= 0) {
      state.sparkAt = 0.45 + (state.time % 0.3);
      emit('spark', model.fires[1], { count: 5, speed: 0.5 });
    }
  }

  const avatar = {
    id, name: profile.name ?? kind, kind, vehicle: true, bodyScale: 1, alive: false, team: 'bravo',
    group, hull, head, torso, hips: empty(), lLeg: empty(), rLeg: empty(), lArm: empty(), rArm: empty(), lElbow: empty(), rElbow: empty(),
    weaponModel: {
      root: new THREE.Object3D(), reloadT: 0, update() {}, resetPose() {}, stopDeathEffects() {}, dispose() {},
      getMuzzleWorldPosition(out = muzzleOut) { muzzle.updateWorldMatrix(true, false); return out.setFromMatrixPosition(muzzle.matrixWorld); },
    },
    tag: tagRes.sprite, hpSpr: hpRes.sprite, limbStates: [],
    parts: { panels, pivot, wheels, legs },
    /** ParticleField for smoke, fire and debris; the roster sets it, tests may leave it null. */
    fx: null,
    get damageStage() { return state.stage; },
    fadeMaterials: [body, bodyInstanced],
    flashMaterials: [body, bodyInstanced],
    deathT: 0, deathForcedUntil: 0, hitT: 0, hitSide: 1, lastImpact: null, lastHp: null, motionSeeded: false,
    px: 0, pz: 0, py: null, lastYaw: null, moveSpeed: 0, phase: 0, disguised: false,
    updateHealth(t01) {
      if (!hpRes.ctx) return;
      const c = hpRes.ctx; c.clearRect(0, 0, 256, 64); c.fillStyle = '#10141a'; c.fillRect(0, 52, 256, 12);
      c.fillStyle = t01 > 0.5 ? '#7fd069' : t01 > 0.25 ? '#ffb340' : '#ff3355';
      c.fillRect(0, 52, Math.max(0, Math.round(256 * Math.max(0, Math.min(1, t01)))), 12); hpRes.texture.needsUpdate = true;
    },
    /** Fresh spawn: level hull, clean paint, panels and labels back. */
    reset() {
      avatar.alive = true; avatar.deathT = 0; avatar.deathForcedUntil = 0; avatar.hitT = 0; avatar.motionSeeded = false; avatar.lastImpact = null;
      hull.rotation.set(0, 0, 0); hull.position.set(0, 0, 0); group.visible = true; group.rotation.set(0, 0, 0); group.scale.set(1, 1, 1);
      state.stage = 0; state.gait = 0; state.speed = 0; state.steer = 0; state.yaw = null; state.wreckAt = 0;
      pivot.rotation.set(0, 0, 0); pivot.position.set(...model.turret.pivot);
      setStage(0, 1);
      setVehicleMaterialState(glow, { soot: 0, lamps: 1 });
      if (wheels) poseWheels(wheels, state.wheelAngle, 0);
      if (legs) poseLegs(legs, hull, state.distance, 0);
      for (const m of [body, bodyInstanced, signal, glow]) m.opacity = 1;
      tagRes.sprite.visible = true; hpRes.sprite.visible = true;
    },
    /** Death without limb physics: the hull keeps its world pose and burns out in update(). */
    beginDeath() {
      if (!avatar.alive) return false;
      avatar.alive = false; avatar.deathT = 0; avatar.hitT = 0; tagRes.sprite.visible = false; hpRes.sprite.visible = false;
      avatar.hips.position.copy(group.position); avatar.moveSpeed = 0;
      panels.forEach(panel => { panel.visible = false; });
      signal.emissive.setHex(0x000000);
      emit('debris', [0, model.top * 0.55, 0], { count: 30, scale: 2 });
      emit('fire', [0, model.top * 0.5, 0], { count: 8, scale: 1.4, speed: 1.5 });
      return true;
    },
    update(dt = 0, remote = null) {
      const step = Math.max(0, Math.min(dt, 0.1));
      state.time += step;
      if (remote && avatar.alive) {
        // A hull first seen already damaged (late join) shows its state without a burst.
        const seen = avatar.motionSeeded;
        // Server hulls move by position only (their row speed is 0): read the motion off the rows.
        let travelled = seen ? Math.hypot(remote.x - avatar.px, remote.z - avatar.pz) : 0;
        if (travelled > 2) travelled = 0;
        avatar.px = remote.x; avatar.pz = remote.z; avatar.motionSeeded = true;
        const yaw = Number.isFinite(remote.yaw) ? remote.yaw : 0;
        const turned = state.yaw === null ? 0 : Math.atan2(Math.sin(yaw - state.yaw), Math.cos(yaw - state.yaw));
        state.yaw = yaw;
        const speed = step > 0 ? travelled / step : 0;
        state.speed += (Math.min(12, speed) - state.speed) * (1 - Math.exp(-step * 8));
        avatar.moveSpeed = state.speed;
        state.distance += travelled + Math.abs(turned) * 1.4;
        const walking = step > 0 ? Math.min(1, (state.speed + Math.abs(turned / step) * 1.4) / 0.8) : 0;
        state.gait += (walking - state.gait) * (1 - Math.exp(-step * 6));
        if (wheels) {
          const steer = step > 0 && state.speed > 0.2 ? Math.max(-0.45, Math.min(0.45, turned / step * 0.35)) : 0;
          state.steer += (steer - state.steer) * (1 - Math.exp(-step * 10));
          state.wheelAngle -= travelled / wheels.radius;
          if (travelled > 0 || Math.abs(state.steer - state.posedSteer) > 0.004) {
            state.posedSteer = state.steer;
            poseWheels(wheels, state.wheelAngle, state.steer);
          }
        }
        // Suspension and gait bob: cosmetic, a few centimetres.
        const bobbing = Math.min(1, state.gait);
        hull.position.y = Math.sin(state.distance * (legs ? Math.PI / WALKER_GAIT.stride : 7)) * model.bob * bobbing;
        hull.rotation.z = Math.sin(state.distance * (legs ? Math.PI / (WALKER_GAIT.stride * 2) : 4.3)) * model.bob * 0.35 * bobbing;
        if (legs && (state.gait > 0.003 || travelled > 0 || turned !== 0)) poseLegs(legs, hull, state.distance, state.gait);
        const pitch = Number.isFinite(remote.pitch) ? Math.max(-0.32, Math.min(0.45, remote.pitch)) : 0;
        pivot.rotation.x += (pitch - pivot.rotation.x) * (1 - Math.exp(-step * 10));
        const firing = remote.firing || remote.npcAttack === 'firing';
        pivot.position.z = model.turret.pivot[2] + (firing ? Math.abs(Math.sin(state.time * 47)) * 0.045 : 0);
        signal.emissive.setHex(SIGNAL[remote.npcAttack] ?? 0x000000);
        const frac = Number.isFinite(remote.hp) ? Math.max(0, Math.min(1, remote.hp / profile.hp)) : 1;
        const stage = frac > VEHICLE_DAMAGE_STAGES[0] ? 0 : frac > VEHICLE_DAMAGE_STAGES[1] ? 1 : 2;
        if (stage !== state.stage) setStage(stage, frac, seen);
        damageEffects(step);
        // The beacon blinks (faster while it drops troops), the reactor core breathes.
        const lamps = kind === 'apc' ? ((state.time * (remote.npcAttack === 'deploy' ? 4 : 1.1)) % 1 < 0.2 ? 1.6 : 0.12)
          : 0.75 + 0.45 * Math.sin(state.time * (state.stage > 1 ? 9 : 2.6));
        setVehicleMaterialState(glow, { lamps, soot: SOOT[state.stage] * 0.4 });
        avatar.hips.position.copy(group.position);
      } else if (!avatar.alive) {
        avatar.deathT += step;
        const t = Math.min(1, avatar.deathT / DEATH_SECONDS), ease = 1 - (1 - t) * (1 - t);
        if (legs) {
          // The walker buckles: the body drops between its planted feet.
          hull.position.y = -1.0 * t * t; hull.rotation.x = -0.12 * ease; hull.rotation.z = 0.16 * ease;
          if (avatar.deathT - step < DEATH_SECONDS) poseLegs(legs, hull, state.distance, state.gait * (1 - ease));
        } else {
          hull.position.y = -0.12 * ease; hull.rotation.z = (kind === 'buggy' ? 0.3 : 0.12) * ease;
        }
        pivot.rotation.x += (-0.3 - pivot.rotation.x) * (1 - Math.exp(-step * 5));
        setVehicleMaterialState(body, { soot: 0.55 + 0.45 * ease, lamps: 0, burn: Math.max(0.12, 1 - avatar.deathT / 8) });
        setVehicleMaterialState(glow, { soot: 1, lamps: 0 });
        signal.emissive.setHex(0x000000);
        state.wreckAt -= step;
        if (state.wreckAt <= 0 && avatar.deathT < 8.5) {
          state.wreckAt = 0.22;
          emit('smoke', model.vents[0], { count: 1, scale: 1.1, alpha: 0.85 });
          if (avatar.deathT < 4.5) emit('fire', model.fires[state.fireIndex++ % model.fires.length], { count: 1, scale: 0.8 });
          emit('ember', model.fires[0], { count: 2 });
        }
      }
      // Lit parts follow the hull's fade even though the roster never lists them.
      signal.opacity = glow.opacity = body.opacity;
    },
    dispose() {
      wheels?.mesh.dispose();
      if (legs) { legs.upperMesh.dispose(); legs.lowerMesh.dispose(); legs.footMesh.dispose(); }
      disposeObjectTree(group); group.removeFromParent();
      for (const resource of resources) resource.dispose();
    },
  };
  avatar.updateHealth(1);
  setStage(0, 1);
  prepareCharacterTree(group, false);
  return avatar;
}

/**
 * Hidden meshes that make the Bastion enemy programs (plain and instanced hull
 * paint, shared by the infantry role armour) link on the loading screen. Also
 * fills the vehicle geometry cache.
 */
export function bastionWarmupRig() {
  const group = new THREE.Group(); group.name = 'bastion-enemy-warmup'; group.visible = false;
  const material = hullMaterial('bastion-hull');
  const [model] = ['buggy', 'apc', 'walker'].map(vehicleModel);
  const plain = new THREE.Mesh(model.signal, material);
  const copies = new THREE.InstancedMesh(model.signal, instancedVehicleMaterial(material), 1);
  group.add(plain, copies);
  return { group, dispose() { copies.dispose(); material.dispose(); group.removeFromParent(); } };
}
