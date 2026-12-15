import * as THREE from '../vendor/three.module.js';
import { leanBodyPoint } from '../../../shared/player-lean.js';
import { createRivetParts } from './rivet-model.js';
import { createFallbackOperatorParts } from './operator-fallback.js';

export const UPPER_ARM = 0.34;
export const FOREARM = 0.34;
const LEG_SEGMENT = 0.325;
const SHOULDER_X = 0.32;
const SHOULDER_Y = 1.43;

/** Both sets of meshes are authored in these gameplay joint frames. */
export function buildOperator(materials) {
  const parts = createRivetParts(materials) || createFallbackOperatorParts(materials);
  for (const side of ['l', 'r']) {
    const leg = new THREE.Group();
    const skeleton = new THREE.Group();
    const thigh = parts[`${side}Thigh`];
    const knee = parts[`${side}Knee`];
    const boot = parts[`${side}Boot`];
    thigh.name = 'operator_thigh';
    knee.name = 'operator_knee';
    boot.name = 'operator_boot';
    knee.position.y = boot.position.y = -LEG_SEGMENT;
    leg.add(skeleton);
    skeleton.add(thigh);
    thigh.add(knee);
    knee.add(boot);
    leg.userData.joints = { skeleton, thigh, knee, boot };
    parts[`${side}Leg`] = leg;

    const arm = parts[`${side}Arm`];
    const elbow = parts[`${side}Elbow`];
    const hand = parts[`${side}Hand`];
    hand.name = 'operator_hand';
    arm.add(elbow);
    elbow.add(hand);
    elbow.position.y = -UPPER_ARM;
    hand.position.y = -FOREARM;
  }
  parts.pack.name = 'operator_pack';
  parts.pouches.name = 'operator_pouches';
  parts.pack.position.set(0, 0.20, 0.18);
  parts.pouches.position.set(0, -0.075, -0.19);
  parts.torso.add(parts.pack, parts.pouches);
  return parts;
}

function setSegmentLength(segment, length, restLength) {
  const stretch = length / restLength;
  for (const child of segment.children) {
    // Fitted cuffs ride the same sleeve vertices when the hand reaches out.
    // The elbow and wrist joints take their own solved translations below.
    if (!child.isMesh && !child.userData.cosmetic) continue;
    child.userData.restY ??= child.position.y;
    child.userData.restScaleY ??= child.scale.y;
    child.position.y = child.userData.restY * stretch;
    child.scale.y = child.userData.restScaleY * stretch;
  }
}

/** The armory displays this relaxed pose directly. Respawns also start here. */
export function restOperatorArms(av) {
  for (const [side, arm, elbow, hand] of [[-1, av.lArm, av.lElbow, av.lHand], [1, av.rArm, av.rElbow, av.rHand]]) {
    arm.position.set(side * SHOULDER_X, SHOULDER_Y, 0);
    arm.rotation.set(0, 0, side * 0.08);
    arm.scale.set(1, 1, 1);
    elbow.position.set(0, -UPPER_ARM, 0);
    elbow.rotation.set(side < 0 ? 0.12 : 0.18, 0, 0);
    elbow.scale.set(1, 1, 1);
    hand.position.set(0, -FOREARM, 0);
    hand.rotation.set(0, side * -0.12, 0);
    setSegmentLength(arm, UPPER_ARM, UPPER_ARM);
    setSegmentLength(elbow, FOREARM, FOREARM);
  }
}

const down = new THREE.Vector3(0, -1, 0);
const LEAN_AXIS = new THREE.Vector3(0, 0, 1);
const target = new THREE.Vector3();
const direction = new THREE.Vector3();
const pole = new THREE.Vector3();
const joint = new THREE.Vector3();
const foreDirection = new THREE.Vector3();
const foreRotation = new THREE.Quaternion();
const handRotation = new THREE.Quaternion();
const rootRotation = new THREE.Quaternion();
const reloadTarget = new THREE.Vector3();

/** Analytic two-bone pose in avatar space, driven by the assembled gun's palm anchors. */
export function poseOperatorArm(av, side, anchor, reload = 0) {
  const arm = side < 0 ? av.lArm : av.rArm;
  const elbow = side < 0 ? av.lElbow : av.rElbow;
  const hand = side < 0 ? av.lHand : av.rHand;
  arm.position.set(side * SHOULDER_X, SHOULDER_Y - av.crouchPose * 0.29 * (1 - (av.pronePose || 0)) - (av.pronePose || 0) * 1.08, (av.pronePose || 0) * 0.14);
  // Carry the clavicles with the rib cage before solving the elbows. Use a
  // shorter lever than the sleeve caps to leave room for their articulation.
  const m = av.motion;
  arm.position.x += m.shift * 0.55 - m.chestRoll * 0.14;
  arm.position.y += m.lift + side * m.chestRoll * 0.23;
  arm.position.z += m.chestPitch * 0.15 - side * m.chestYaw * 0.23;
  // The shoulders follow the pitched torso top while swimming, by half the
  // torso's lever so the upper arms stay inside their zone margins.
  const swimPitch = av.swimLean || 0;
  arm.position.y -= 0.08 * (1 - Math.cos(swimPitch));
  arm.position.z -= 0.08 * Math.sin(swimPitch);
  // Peek lean carries the shoulders around the hip pivot with the chest.
  if (av.leanT) {
    const shoulder = leanBodyPoint([arm.position.x, arm.position.y, arm.position.z], av.leanT, av.crouchPose);
    arm.position.set(shoulder[0], shoulder[1], shoulder[2]);
  }
  if (anchor) {
    target.set(anchor.x, anchor.y, anchor.z);
    av.weaponModel.modelRoot.localToWorld(target);
    av.group.worldToLocal(target);
    if (reload && side < 0) target.lerp(reloadTarget.set(0.08, 1.08 - av.crouchPose * 0.29 * (1 - (av.pronePose || 0)) - (av.pronePose || 0) * 0.7, -0.33), reload);
  } else {
    target.set(side * 0.34, 0.82 - av.crouchPose * 0.29 * (1 - (av.pronePose || 0)) - (av.pronePose || 0) * 0.5, -0.08);
  }
  direction.subVectors(target, arm.position);
  const distance = Math.max(0.001, direction.length());
  direction.divideScalar(distance);
  // At extreme pitch allow modest extension, keeping the palm on the gun.
  const length = Math.max(UPPER_ARM, distance / 1.98);
  const along = distance / 2;
  const bend = Math.sqrt(Math.max(0, length * length - along * along));
  pole.set(side * 0.8, -1, 0.25);
  // The hitbox arms fold in the leaned body frame, so the elbow pole rolls too.
  if (av.leanRoll) pole.applyAxisAngle(LEAN_AXIS, av.leanRoll);
  pole.addScaledVector(direction, -pole.dot(direction)).normalize();
  joint.copy(arm.position).addScaledVector(direction, along).addScaledVector(pole, bend);
  direction.subVectors(joint, arm.position).normalize();
  arm.quaternion.setFromUnitVectors(down, direction);
  elbow.position.set(0, -length, 0);
  setSegmentLength(arm, length, UPPER_ARM);
  setSegmentLength(elbow, length, FOREARM);
  foreDirection.subVectors(target, joint).normalize();
  foreRotation.setFromUnitVectors(down, foreDirection);
  elbow.quaternion.copy(arm.quaternion).invert().multiply(foreRotation);
  hand.position.set(0, -length, 0);
  av.weaponModel.modelRoot.getWorldQuaternion(handRotation);
  av.group.getWorldQuaternion(rootRotation);
  handRotation.premultiply(rootRotation.invert());
  hand.quaternion.copy(foreRotation).invert().multiply(handRotation);
}

const TAU = 2 * Math.PI;
const LEG_LENGTH = LEG_SEGMENT * 2;
const PLANTED_ANKLE = 0.075;
const SOFT_REACH = LEG_LENGTH - 0.015;

function smooth(t) {
  t = Math.max(0, Math.min(1, t));
  return t * t * (3 - 2 * t);
}

/** Plant the ankle, then recover the heel before driving the knee forward.
 * The carrier points down the hip-to-ankle line. Two equal bones fold either
 * side of that line, so the sole can stay level without stretching the mesh.
 */
function strideLeg(leg, side, stride, gait, weight) {
  const { phase, air, tuck, crouch, forward, lateral } = gait;
  const { thigh, knee, boot } = leg.userData.joints;
  const step = (phase + side * Math.PI / 2 + TAU) % TAU;
  // A walk has double support. At speed the supporting foot sweeps back at
  // running speed, leaving a short flight phase before the next footfall.
  const stance = 0.9 + 2.6 * (1 - smooth((stride - 0.28) / 0.47));
  const t = Math.max(0, (step - stance) / (TAU - stance));
  // Linear on the ground, cubic Hermite on the return. Match both endpoint
  // velocities so the foot travels behind the hip before swinging through.
  const arc = Math.sin(t * Math.PI);
  const returnSpeed = (TAU - stance) / stance / (1 + 5 * (1 - stride) * arc);
  const path = t === 0 ? 1 - 2 * step / stance
    : 2 * smooth(t) - 1 - 2 * returnSpeed * t * (1 - t) * (1 - 2 * t);
  // Shorter, lower steps keep the knees under the hips while backpedalling.
  const walk = stride * (1 - air) * (1 - crouch * 0.5) * (1 + Math.min(0, forward) * 0.24);
  const rock = -arc * (0.25 * arc + 0.48 * Math.sin(t * TAU)) * walk;
  const toe = rock - tuck * (side < 0 ? 0.025 + stride * 0.08 : 0.045 + stride * 0.12);
  const lift = walk * arc * (0.105 * stride + 0.06 * arc)
    + tuck * (side < 0 ? 0.005 + stride * 0.125 : stride * 0.068);
  // A tilted sole needs clearance at the toe and heel. Keep side steps short:
  // the combat envelope widens in depth, never across the gap between legs.
  const height = PLANTED_ANKLE + lift + Math.max(-toe * 0.2, toe * 0.085);
  const down = Math.max(0.08, leg.position.y - height);
  // With the shared walk and sprint cadence, the body travels about 37 cm
  // and 43 cm respectively in 0.9 radians. Each sweep starts half that far ahead.
  const length = 0.21 * (1 + 0.6 * (1 - stride));
  const ahead = walk * (length * forward * path + 0.05 * lateral * Math.cos(step))
    - tuck * (0.035 + side * (0.022 + stride * 0.115));
  const across = walk * 0.034 * lateral * Math.cos(step);
  const pitch = Math.atan2(ahead, down) * weight;
  const roll = Math.atan2(across, Math.hypot(down, ahead)) * weight;
  // Ease towards full reach. A hard clamp to a straight knee makes it
  // lock on extension, then snap back into flexion just before contact.
  const distance = Math.hypot(down, ahead, across);
  const reach = distance < SOFT_REACH ? distance
    : SOFT_REACH + 0.014 * (1 - Math.exp((SOFT_REACH - distance) / 0.014));
  const bend = Math.acos(reach / LEG_LENGTH);
  leg.rotation.x += pitch;
  leg.rotation.z = roll;
  thigh.rotation.x += (bend - thigh.rotation.x) * weight;
  knee.rotation.x += (-2 * bend - knee.rotation.x) * weight;
  boot.rotation.set(boot.rotation.x + (bend - boot.rotation.x) * weight, 0, -roll);
  boot.rotateX(toe * weight - pitch);
}

/** The carrier scale still describes the combat envelope. Cancel it on the
 * visual skeleton so crouching bends rigid limbs instead of shrinking them.
 */
export function poseOperatorLeg(leg, prone, swing, stride, gait = null) {
  const { skeleton, thigh, knee, boot } = leg.userData.joints;
  const side = leg.position.x < 0 ? -1 : 1;
  const compression = Math.max(0.5, Math.min(1, leg.scale.y));
  skeleton.scale.y = 1 / compression;
  // Match the shared stance fold, even when a transition is reversed.
  const vertical = Math.max(0.001, Math.cos(leg.rotation.x));
  const floorBend = Math.acos(Math.max(0, Math.min(1,
    (leg.position.y - PLANTED_ANKLE) / (LEG_LENGTH * vertical))));
  const tuck = Math.max(floorBend,
    Math.acos(compression) * (1 - prone) + Math.sin(Math.PI * prone) * 0.65);
  const release = smooth((prone - 0.65) / 0.35);
  const swingT = stride ? swing / stride : 0;
  // Draw one knee forward while pressing the other down into the crawl.
  const crawl = release * Math.sin(swingT * Math.PI / 2) * Math.min(1, stride * 5);
  const swim = gait?.cycle;
  const wet = swim?.weight || 0;
  const flex = wet ? Math.max(0, swim.kneeFlex - side * swim.kick * 0.8) * wet : 0;
  const bend = (tuck * (1 - release) - 0.12 * release - 0.133 * crawl) * (1 - wet);
  // Let the recovering knee open out and the toe push off in a low crawl.
  leg.rotation.z = side * 0.021 * crawl;
  thigh.rotation.x = bend;
  knee.rotation.x = -2 * bend - flex;
  boot.rotation.set(bend + flex * 0.35 + Math.max(0, crawl) * 0.14, 0, 0);

  const mobile = (1 - wet) * (1 - smooth(prone * 3));
  if (gait && mobile > 0 && (stride > 0.001 || gait.air > 0.001)) strideLeg(leg, side, stride, gait, mobile);
  if (prone > 0 && prone < 1) kneelToProne(leg, prone, gait?.crouch || 0);
}

/** Lower onto the knee pad, then swing the boot back on its toe. Solve from
 * the current pose so reversing halfway uses the very same arc. */
function kneelToProne(leg, prone, crouch) {
  const { thigh, knee, boot } = leg.userData.joints;
  const fold = 0.13 * Math.sin(Math.PI * prone) ** 2 * (1 - crouch);
  thigh.rotation.x += fold;
  knee.rotation.x -= fold;
  const thighPitch = leg.rotation.x + thigh.rotation.x;
  const kneeY = leg.position.y - LEG_SEGMENT * Math.cos(thighPitch);
  // The widest point of the knee cup is 16 cm from its pivot. The thigh
  // retracts into the pelvis as the hips settle, particularly from a squat.
  const lift = Math.max(0, 0.162 - kneeY);
  leg.position.y += lift;
  boot.rotateX(Math.min(0.31, prone * Math.PI / 2) * (1 - smooth((prone - 0.72) / 0.28)));
  const shinPitch = thighPitch + knee.rotation.x;
  const footPitch = shinPitch + boot.rotation.x;
  const c = Math.cos(footPitch), s = Math.sin(footPitch);
  // Tread lugs, toe lugs and the outsole rim successively take the weight.
  const sole = Math.max(0.068 * c - 0.147 * s, 0.063 * c - 0.188 * s, 0.043 * c - 0.217 * s);
  const reach = (kneeY + lift - sole - 0.003) / LEG_SEGMENT;
  if (Math.cos(shinPitch) > reach || lift > 0) {
    let flex = Math.acos(Math.max(-1, reach)) + shinPitch;
    if (flex < 0) flex *= smooth(lift / 0.04);
    knee.rotation.x -= flex;
    boot.rotateX(flex);
  }
}
