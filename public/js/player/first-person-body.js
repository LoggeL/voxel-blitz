import { applyBodyCosmetics } from '../cosmetics/skins.js';
import { pronePose, stepSwim, swimCycle, swimEffort } from '../../../shared/player-stance.js';
import { leanBodyPoint, leanRoll } from '../../../shared/player-lean.js';
import * as THREE from '../vendor/three.module.js';
import { disposeObjectTree } from '../engine/dispose.js';
import { smooth01 } from '../util/math.js';
import { createBlenderParts } from '../engine/blender-assets.js';
import { FootstepCadence } from '../audio/footsteps.js';

// RIVET's joint spacing and the distance from its ankle to the lowest lug.
const SEGMENT = 0.325;
const SOLE = 0.068;

// The chest reaches from the hips up to the shoulder line the first-person
// arms hang from (viewmodel-arms.js), so looking down shows a whole upper body
// instead of a stump. Its front face still stays behind the eye plane, and the
// crouch drop and squash keep it clear of the lowered camera.
const BODY_POSE = Object.freeze({
  hipsY: 0.72,
  hipsZ: 0.12,
  torsoY: 1.08,
  torsoZ: 0.24,
  torsoHeight: 0.56,
  torsoCrouchDrop: 0.46,
  torsoCrouchSquash: 0.45,
  hipCrouchDrop: 0.205,
  legX: 0.13,
  legY: SEGMENT * 2 + SOLE,
});

const PITCH_AXIS = new THREE.Vector3(1, 0, 0);
const bootPitch = new THREE.Quaternion();

// Height of the ankle when balanced on the heel, ball or toe lugs in
// rivet/limbs.py. The fallback boot has a flat rectangular sole instead.
function ankleHeight(pitch, rivet) {
  const c = Math.cos(pitch), s = Math.sin(pitch);
  if (!rivet) return SOLE * c + Math.max(0.10 * s, -0.20 * s);
  return Math.max(SOLE * c + Math.max(0.060 * s, -0.147 * s), 0.063 * c - 0.188 * s);
}

/** Place the ankle in body space and return the highest reachable hip.
 * The left boot touches down at +π/2, the right at -π/2. Lift peaks before
 * the feet pass so the heel recovers first and the shin swings through.
 */
function stepTarget(entry, body, swing, passing, shift, emphasis, prone) {
  const { side, target } = entry;
  const { forward, lateral, stride, crouch } = body;
  const lead = -side * swing;
  const lift = Math.max(0, -side * passing);
  const upright = 1 - prone;
  const crawl = Math.max(0, lead) * stride * prone;
  // Extend the shins behind the player before the hips drop into prone.
  const walking = upright ** 3;
  const travel = lead * stride * (1 - 0.18 * passing ** 2) * (1 - 0.5 * crouch) * walking;
  const across = lateral * travel;
  // The closing leg steps in beside the other boot, never through it.
  target.x = across * (side * across > 0 ? 0.215 : 0.034) - shift + side * crawl * 0.06;
  target.z = -forward * travel * 0.31 + 0.645 * (1 - walking) - 0.025 * crawl;
  const roll = lead * forward;
  entry.pitch = (roll > 0 ? 0.15 : -0.29) * roll ** 2 * stride * (1 - 0.7 * crouch) * emphasis * upright - 1.1 * prone;
  target.y = ankleHeight(entry.pitch, body.group.userData.blenderAsset === 'rivet')
    + lift ** 2 * stride * (0.14 - 0.07 * crouch) * (1 - 0.25 * lead) * upright + 0.018 * prone;
  return target.y + Math.sqrt(Math.max(0, (2 * SEGMENT) ** 2 - target.x ** 2 - target.z ** 2));
}

/** Roll toward the ankle, then solve the two equal links in that plane.
 * The knee faces -Z. A free foot folds up on takeoff and reaches down on
 * descent. Swimming takes over as the body settles into the water.
 */
function poseLeg(entry, cycle, air, tuck, swing, rivet) {
  const { leg, knee, boot, target, side } = entry;
  const planted = 1 - air - cycle.weight;
  const { x, z } = target;
  const y = leg.position.y - target.y;
  const down = Math.hypot(x, y);
  const bend = Math.acos(Math.min(1, Math.hypot(down, z) / (2 * SEGMENT)));
  const lead = 0.5 - side * (0.17 + swing * 0.32);
  const kick = -side * cycle.kick;
  const thigh = (Math.atan2(-z, down) + bend) * planted
    + (0.16 + tuck * (0.32 + lead * 0.42)) * air - (cycle.legTrail + kick) * 2;
  leg.rotation.set(thigh, 0, Math.atan2(x, y) * planted, 'ZXY');
  knee.rotation.x = -2 * bend * planted - (0.25 + tuck * (0.95 - lead * 0.16)) * air
    - (cycle.kneeFlex + Math.max(0, kick)) * 2.2;
  // Point the toes only after the knees lift, then flatten for touch-down.
  const pitch = entry.pitch * planted
    - (0.08 + tuck * (0.34 - lead * 0.28)) * air ** 2 * tuck - cycle.legTrail * 3 - kick;
  boot.quaternion.copy(leg.quaternion).multiply(knee.quaternion).invert()
    .multiply(bootPitch.setFromAxisAngle(PITCH_AXIS, pitch));
  // Blending free and planted joint angles changes the vertical reach.
  // Recheck the sole while the foot is leaving or returning to the floor.
  if (planted === 1) return 0;
  const reach = SEGMENT * (Math.cos(thigh) + Math.cos(thigh + knee.rotation.x)) * Math.cos(leg.rotation.z);
  return Math.max(0, reach + ankleHeight(pitch, rivet) - leg.position.y);
}

export function makeFirstPersonBody() {
  const group = new THREE.Group();
  group.name = 'first-person-body';
  group.rotation.order = 'YXZ';
  const cloth = new THREE.MeshLambertMaterial({ color: 0x44515e });
  const armor = new THREE.MeshLambertMaterial({ color: 0x202831 });
  const bootMaterial = new THREE.MeshLambertMaterial({ color: 0x0b0f14 });
  // The local body is a peripheral silhouette, not a second chest in front of
  // the camera. Its upper mass stays below and slightly behind the eye line.
  const hips = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.18, 0.25), armor);
  hips.position.set(0, BODY_POSE.hipsY, BODY_POSE.hipsZ);
  const torso = new THREE.Mesh(new THREE.BoxGeometry(0.48, BODY_POSE.torsoHeight, 0.26), cloth);
  torso.position.set(0, BODY_POSE.torsoY, BODY_POSE.torsoZ);
  const thighGeometry = new THREE.BoxGeometry(0.18, 0.36, 0.21);
  const shinGeometry = new THREE.BoxGeometry(0.16, 0.34, 0.19);
  const bootGeometry = new THREE.BoxGeometry(0.18, SOLE * 2, 0.3).translate(0, 0, -0.05);

  function makeLeg(side) {
    const leg = new THREE.Group();
    leg.position.set(side * BODY_POSE.legX, BODY_POSE.legY, 0.04);
    const thigh = new THREE.Mesh(thighGeometry, cloth);
    thigh.position.y = -0.17;
    const knee = new THREE.Group();
    knee.position.y = -SEGMENT;
    const shin = new THREE.Mesh(shinGeometry, armor);
    shin.position.y = -0.16;
    const boot = new THREE.Mesh(bootGeometry, bootMaterial);
    boot.position.y = -SEGMENT;
    knee.add(shin, boot);
    leg.add(thigh, knee);
    return { leg, knee, boot, side, target: new THREE.Vector3(), pitch: 0 };
  }

  const left = makeLeg(-1);
  const right = makeLeg(1);
  group.add(hips, torso, left.leg, right.leg);
  const rivet = createBlenderParts('rivet', { names: ['torso', 'hips',
    'lThigh', 'lKnee', 'lBoot', 'rThigh', 'rKnee', 'rBoot'], materialFor(original) {
    const material = original.clone();
    if (original.userData.slot === 'dark') material.userData.paletteColor = 0x44515e;
    else if (original.userData.paletteColor === 0x26323b || original.userData.slot === 'suit') {
      material.userData.paletteColor = 0x202831;
    }
    return material;
  } });
  if (rivet) {
    // Keep the local body's established peripheral pose carriers. Its chest is
    // compressed below the camera; legs retain the authored armor and boots.
    const replacements = [[hips, rivet.hips], [torso, rivet.torso]];
    // The authored chest already spans hips to shoulders; only its depth is
    // trimmed so nothing reaches past the eye plane.
    rivet.torso.scale.set(1, BODY_POSE.torsoHeight / 0.5, .62);
    for (const [side, entry] of [['l', left], ['r', right]]) {
      const thigh = entry.leg.children.find(object => object.isMesh);
      const shin = entry.knee.children.find(object => object.isMesh && object !== entry.boot);
      replacements.push([thigh, rivet[`${side}Thigh`]], [shin, rivet[`${side}Knee`]], [entry.boot, rivet[`${side}Boot`]]);
      // The delivered limb meshes already contain their offset from the joint.
      rivet[`${side}Thigh`].position.y = .17;
      rivet[`${side}Knee`].position.y = .16;
    }
    const oldGeometry = new Set(), oldMaterials = new Set();
    for (const [carrier, replacement] of replacements) {
      oldGeometry.add(carrier.geometry); oldMaterials.add(carrier.material);
      carrier.geometry = new THREE.BufferGeometry();
      // Empty carriers keep the public body API intact without drawing a box.
      carrier.material = new THREE.MeshBasicMaterial();
      carrier.add(replacement);
    }
    for (const geometry of oldGeometry) geometry.dispose();
    for (const material of oldMaterials) material.dispose();
    group.userData.blenderAsset = 'rivet';
  }
  const body = {
    group,
    setCosmetics(loadout) { applyBodyCosmetics(body, loadout); },
    hips,
    torso,
    left,
    right,
    crouch: 0,
    disposed: false,
  };
  resetFirstPersonBody(body);
  return body;
}

export function resetFirstPersonBody(body) {
  if (!body || body.disposed) return;
  body.previewContacts?.reset();
  body.crouch = 0;
  body.stride = 0;
  body.air = 0;
  body.land = 0;
  body.settle = 0;
  body.forward = 1;
  body.lateral = 0;
  body.clock = 0;
  body.swim = 0;
  body.swimEffort = 0;
  body.swimPhase = 0;
  body.group.visible = true;
  body.group.rotation.set(0, 0, 0);
  body.group.scale.set(1, 1, 1);
  body.hips.position.set(0, BODY_POSE.hipsY, BODY_POSE.hipsZ);
  body.hips.rotation.set(0, 0, 0);
  body.torso.position.set(0, BODY_POSE.torsoY, BODY_POSE.torsoZ);
  body.torso.rotation.set(0, 0, 0);
  body.torso.scale.y = 1;
  body.left.leg.position.set(-BODY_POSE.legX, BODY_POSE.legY, 0.04);
  body.right.leg.position.set(BODY_POSE.legX, BODY_POSE.legY, 0.04);
  body.left.leg.rotation.set(0, 0, 0);
  body.right.leg.rotation.set(0, 0, 0);
  body.left.knee.rotation.set(0, 0, 0);
  body.right.knee.rotation.set(0, 0, 0);
  body.left.boot.rotation.set(0, 0, 0);
  body.right.boot.rotation.set(0, 0, 0);
}

export function updateFirstPersonBody(
  body,
  dt,
  pos,
  yaw,
  speed,
  crouching,
  alive,
  deathElapsed,
  deathSide,
  scopeActive,
  proneT = 0,
  motion = {},
) {
  if (!body || body.disposed || !pos) return;
  body.group.visible = !scopeActive;
  body.group.position.set(pos.x, pos.y, pos.z);
  const seconds = Math.max(0, Math.min(0.1, dt));
  const follow = 1 - Math.exp(-13 * seconds);
  const grounded = motion.grounded !== false && !motion.vaulting;
  let contact = motion.groundContact;
  if (!contact) {
    contact = body.previewContacts ??= new FootstepCadence();
    contact.update(seconds, { ...motion, speed, grounded, crouch: crouching, prone: proneT > 0 });
  }
  body.clock += seconds;
  body.stride += ((alive && grounded ? Math.min(1, Math.max(0, speed) / 5.8) : 0) - body.stride) * follow;
  body.air += ((alive && !grounded ? 1 : 0) - body.air) * follow;
  body.land = Math.max(contact.landing || 0, body.land * Math.exp(-12 * seconds));
  // Floating (swimming, not touching the bottom) leans the body into the water;
  // wading in shallow water keeps the walk. The lean fades under crouch (the
  // dive input) and prone, which keep their own stances.
  const floating = alive && motion.swimming === true && motion.grounded === false && !motion.vaulting;
  body.swim = stepSwim(body.swim || 0, floating, seconds);
  body.swimEffort = (body.swimEffort || 0) + (swimEffort(speed) - (body.swimEffort || 0)) * follow;
  if (body.swim > 0.01) body.swimPhase = (body.swimPhase || 0) + seconds * (2.4 + 3.4 * body.swimEffort);
  const forward = speed > 0.1 && Number.isFinite(motion.forwardSpeed) ? motion.forwardSpeed / speed : 1;
  const lateral = speed > 0.1 && Number.isFinite(motion.lateralSpeed) ? motion.lateralSpeed / speed : 0;
  body.forward += (forward - body.forward) * follow;
  body.lateral += (lateral - body.lateral) * follow;
  const stride = body.stride;
  body.crouch += ((crouching && alive ? 1 : 0) - body.crouch) * follow;
  const crouch = body.crouch;
  if (!alive) {
    const death = smooth01(deathElapsed / 0.9);
    body.group.position.y -= death * 0.14;
    body.group.rotation.set(death * 1.08, yaw, deathSide * death * 0.92);
    body.torso.rotation.x = death * 0.28;
    body.hips.rotation.z = deathSide * death * 0.2;
    body.left.leg.rotation.x = -death * 0.5;
    body.right.leg.rotation.x = death * 0.72;
    body.left.knee.rotation.x = death * 0.34;
    body.right.knee.rotation.x = death * 0.62;
    return;
  }

  // The local body has no hitbox to honour, so its swim lean and flutter kick
  // are wider than the third-person avatar's; the airborne tuck yields to them.
  const prone = pronePose(proneT);
  const upright = 1 - prone;
  const cycle = swimCycle(body.swimPhase, body.swimEffort, body.swim * (1 - crouch) * upright);
  const air = grounded ? 0 : body.air * (1 - body.swim) * upright * (1 - crouch);
  const tuck = motion.vaulting ? 1.15 : 1 - 0.77 * smooth01(-(motion.verticalVelocity || 0) / 9);
  const swing = Math.sin(contact.phase), passing = Math.cos(contact.phase);
  const emphasis = motion.reducedMotion ? 0.15 : 1;
  const weight = stride * emphasis * upright * (1 - cycle.weight - air);
  const shift = passing * weight * 0.026;
  const twist = swing * weight * body.forward;
  const leftLimit = stepTarget(body.left, body, swing, passing, shift, emphasis, prone);
  const rightLimit = stepTarget(body.right, body, swing, passing, shift, emphasis, prone);

  // The pelvis carries both legs. Leave room for the longer reach at
  // contact, then rise into mid-stance as the supporting foot passes under it.
  body.settle += (body.land - body.settle) * follow;
  const compression = (0.104 * body.land + 0.055 * body.settle) * (1 - 0.85 * crouch);
  const reachDrop = (stride * body.forward) ** 2 * (0.081 - 0.038 * passing ** 2 * emphasis) * (1 - crouch);
  const drop = crouch * BODY_POSE.hipCrouchDrop + compression + reachDrop;
  let hipY = Math.min(leftLimit, rightLimit, (BODY_POSE.legY - drop * upright) * upright + 0.25 * prone);
  const bob = cycle.bob * 1.5 * emphasis;
  const hipZ = 0.04 + 0.81 * prone;
  body.group.rotation.set(0, yaw, 0);
  body.left.leg.position.set(-BODY_POSE.legX + shift, hipY + bob, hipZ);
  body.right.leg.position.set(BODY_POSE.legX + shift, hipY + bob, hipZ);
  const rivet = body.group.userData.blenderAsset === 'rivet';
  const leftRaise = poseLeg(body.left, cycle, air, tuck, swing, rivet);
  const rightRaise = poseLeg(body.right, cycle, air, tuck, swing, rivet);
  if (!floating) {
    hipY += Math.max(leftRaise, rightRaise);
    body.left.leg.position.y = body.right.leg.position.y = hipY + bob;
  }

  const pelvis = body.hips;
  pelvis.position.set(shift, hipY + bob + (BODY_POSE.hipsY - BODY_POSE.legY) * upright,
    BODY_POSE.hipsZ * upright + 0.8 * prone);
  pelvis.rotation.set(-cycle.hipsPitch * 1.4 - Math.PI / 2 * prone,
    -twist * 0.1, weight * passing * 0.04 + cycle.sway * 0.03 * emphasis);
  // The chest counter-rotates against the hips. Its front stays behind
  // the eye plane during a stroke and below the lowered crouch camera.
  const breathing = Math.sin(body.clock * 2.3) * 0.004 * (1 - stride) * (1 - body.air) * emphasis;
  const chestHeight = BODY_POSE.torsoY - BODY_POSE.legY - crouch * (BODY_POSE.torsoCrouchDrop - BODY_POSE.hipCrouchDrop)
    + breathing - body.settle * 0.012;
  body.torso.position.y = hipY + chestHeight * upright + 0.05 * prone + bob;
  body.torso.position.z = BODY_POSE.torsoZ * upright + 0.4 * prone + cycle.torsoPitch * 0.27;
  body.torso.scale.y = 1 - crouch * BODY_POSE.torsoCrouchSquash;
  body.torso.rotation.x = (crouch * 0.12 - body.settle * 0.1) * upright - cycle.torsoPitch * 1.4 - Math.PI / 2 * prone;
  body.torso.rotation.y = twist * 0.047;
  // The peek lean rolls the chest about the hips together with the camera.
  const lean = (Number(motion.leanT) || 0) * (1 - prone);
  const chest = leanBodyPoint([shift * 0.55, body.torso.position.y, body.torso.position.z], lean, crouch);
  body.torso.position.x = chest[0];
  body.torso.position.y = chest[1];
  body.torso.rotation.z = leanRoll(lean) - passing * weight * 0.02;
}

/** Terminal cleanup for every scene object and GPU resource created by the factory. */
export function disposeFirstPersonBody(body) {
  if (!body || body.disposed) return;
  body.disposed = true;
  body._skinLayer?.clear();
  body.group.removeFromParent();
  disposeObjectTree(body.group);
  body.group.clear();
}
