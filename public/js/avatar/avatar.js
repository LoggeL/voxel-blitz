import { pronePose, stepSwim, swimCycle, swimEffort } from '../../../shared/player-stance.js';
import { leanBodyPoint, leanRoll } from '../../../shared/player-lean.js';
import * as THREE from '../vendor/three.module.js';
import { disposeObjectTree } from '../engine/dispose.js';
import { prepareCharacterTree } from '../engine/character-light.js';
import { imagegenMap } from '../engine/blender-assets.js';
import { bindRivetDetail } from '../engine/rivet-detail.js';
import { clamp01 } from '../util/math.js';
import { hashHue, hashInt } from '../util/hash.js';
import { AvatarWeaponModel } from './avatar-weapon.js';
import { prepareDeathPart, stepDeathPart } from './death-physics.js';
import { AvatarMotion } from './avatar-motion.js';
import { buildOperator, poseOperatorArm, poseOperatorLeg, restOperatorArms } from './operator-model.js';

const LEAN_AXIS = new THREE.Vector3(0, 0, 1);
const LEAN_TURN = new THREE.Quaternion();
const LEAN_POINT = [0, 0, 0];

export const TEAM_AVATAR_COLORS = Object.freeze({
  alpha: Object.freeze({ suit: 0x38bdf8, dark: 0x0c4a6e, accent: 0x2aa4f4, visor: 0x62c3ff }),
  bravo: Object.freeze({ suit: 0xfb923c, dark: 0x7c2d12 }),
});

export function disposeAvatar(av) {
  av._skinLayer?.clear();
  av._roleLayer?.clear();
  av._roleLayer = null;
  av.weaponModel?.dispose();
  if (typeof av.dispose === 'function' && av.vehicle) av.dispose();
  else disposeObjectTree(av.group);
}

// The authored enamel and mirror coating are orange, bravo's colour. A team with
// its own accent repaints both over neutral scans; other rows get the authored pair.
function paintFinish({ material, map, color }, teamColor, neutralMap) {
  material.color.setHex(teamColor ?? color);
  // Only ever swap one map for another: dropping it would change the shader program.
  if (map) material.map = teamColor === undefined ? map : imagegenMap(neutralMap) || map;
}

export function setAvatarTeam(av, team) {
  const normalized = team === 'alpha' || team === 'bravo' ? team : null;
  if (av.team === normalized) return;
  av.team = normalized;
  const palette = normalized ? TEAM_AVATAR_COLORS[normalized] : null;
  const [accent, visor] = av.finishes;
  paintFinish(accent, palette?.accent, 'palette/ivory-ceramic');
  paintFinish(visor, palette?.visor, 'rivet/silver-lens');
  if (palette) {
    av.suitMaterial.color.setHex(palette.suit);
    av.darkMaterial.color.setHex(palette.dark);
    return;
  }
  const hue = hashHue(av.id);
  av.suitMaterial.color.setHSL(hue / 360, 0.32, 0.42);
  av.darkMaterial.color.setHSL(hue / 360, 0.25, 0.2);
}

export function setAvatarOpacity(av, opacity) {
  for (let i = 0; i < av.fadeMaterials.length; i++) av.fadeMaterials[i].opacity = opacity;
  if (av.weaponModel) av.weaponModel.root.visible = opacity > 0.45;
}

export function setAvatarFlash(av, amount) {
  const flash = clamp01(amount);
  for (let i = 0; i < av.flashMaterials.length; i++) {
    av.flashMaterials[i].emissive?.setRGB(flash * 0.9, flash * 0.08, flash * 0.04);
  }
}

/** Keep the third-person arms and the carried weapon on one shared pose contract. */
export function updateAvatarWeaponPose(av, {
  weapon = 0,
  pitch = 0,
  firing = false,
  ads = false,
  reloading = false,
  panic = 0,
  mag,
  crouching = false,
  proneT = 0,
  leanT = 0,
  stride = 0,
  swing = 0,
  dt = 0,
  blend = 1,
  charge = 0,
  quarryBlock = 0,
  mapId = null,
  minigun,
  attachments,
  movement,
  swimming = false,
  speed,
} = {}) {
  const poseBlend = Math.max(0, Math.min(1, Number(blend) || 0));
  const stanceBlend = dt > 0 ? 1 - Math.exp(-dt * 12) : poseBlend;
  av.pronePose = pronePose(proneT);
  av.crouchPose += ((crouching ? 1 : 0) - av.crouchPose) * stanceBlend;
  av.motion.update(dt, { stride, swing, ...movement });
  // Floating (swimming while not grounded) eases into the swim pose; wading
  // keeps walking. Crouch (the dive input) and prone keep their hitbox-backed
  // stances, so the lean fades out underneath them.
  av.swimPose = stepSwim(av.swimPose || 0, !!swimming, dt);
  const effortBlend = dt > 0 ? 1 - Math.exp(-dt * 8) : 1;
  av.swimEffort = (av.swimEffort || 0) +
    (swimEffort(Number.isFinite(speed) ? speed : stride * 5.8) - (av.swimEffort || 0)) * effortBlend;
  if (av.swimPose > 0.01) av.swimPhase = (av.swimPhase || 0) + Math.max(0, dt) * (2.4 + 3.4 * av.swimEffort);
  const cycle = swimCycle(av.swimPhase || 0, av.swimEffort,
    av.swimPose * (1 - av.pronePose) * (1 - clamp01(av.crouchPose)));
  av.swimCycle = cycle;
  av.swimLean = cycle.torsoPitch;
  av.swimHeadTilt = -cycle.headTilt;
  av.swimBob = cycle.bob;
  av.weaponModel.update({
    weapon,
    pitch,
    firing,
    ads,
    reloading,
    panic,
    mag,
    crouchT: av.crouchPose,
    prone: av.pronePose,
    stride,
    swing,
    dt,
    charge,
    quarryBlock,
    mapId,
    minigun,
    attachments,
    swim: cycle.weight,
    swimSway: cycle.sway * cycle.stroke,
  });
  // Add the tiny carrier motion before solving the arms so palms stay on the gun.
  const upright = 1 - av.pronePose;
  const aimDamping = ads || reloading ? 0.25 : 1;
  av.weaponModel.root.position.y += (av.motion.breath * 0.004 - av.motion.landing * 0.009) * upright * aimDamping;
  av.weaponModel.root.rotation.z += (av.motion.side * -0.008 + av.motion.turn * -0.008) * upright * aimDamping;
  // Peek lean rolls the carried weapon with the upper body about the hips; the
  // arms below solve to its palms and the stance pose rolls head and chest.
  av.leanT = (Number(leanT) || 0) * upright;
  av.leanRoll = leanRoll(av.leanT);
  if (av.leanT && av.weaponModel.modelRoot) {
    const root = av.weaponModel.root;
    const point = leanBodyPoint([root.position.x, root.position.y, root.position.z], av.leanT, av.crouchPose, LEAN_POINT);
    root.position.set(point[0], point[1], point[2]);
    root.quaternion.premultiply(LEAN_TURN.setFromAxisAngle(LEAN_AXIS, av.leanRoll));
  }
  if (dt > 0) av.reloadPhase = (av.reloadPhase || 0) + dt / 0.9;
  const reload = av.weaponModel.reloadT * (0.65 + 0.25 * Math.sin(Math.PI * 2 * (av.reloadPhase || 0)));
  av.group.updateMatrixWorld(true);
  poseOperatorArm(av, 1, av.weaponModel.handPose.grip);
  poseOperatorArm(av, -1, av.weaponModel.handPose.support, reload);
}

/** Apply the body-height part of the remote stance without owning world-space movement. */
export function updateAvatarStancePose(av, {
  stride = 0,
  swing = 0,
  blend = 1,
} = {}) {
  const poseBlend = av.pronePose > 0 ? 1 : Math.max(0, Math.min(1, Number(blend) || 0));
  const crouch = clamp01(av.crouchPose);
  const motion = av.motion;
  const upright = 1 - (av.pronePose || 0);
  const settle = motion.landing * (1 - crouch * 0.6) * upright;
  const legScale = 1 - crouch * 0.35 - (settle * 0.022 + motion.air * 0.025) * upright;
  av.lLeg.position.y += ((0.73 - crouch * 0.26 - settle * 0.008) - av.lLeg.position.y) * poseBlend;
  av.rLeg.position.y += ((0.73 - crouch * 0.26 - settle * 0.008) - av.rLeg.position.y) * poseBlend;
  av.lLeg.scale.y += (legScale - av.lLeg.scale.y) * poseBlend;
  av.rLeg.scale.y += (legScale - av.rLeg.scale.y) * poseBlend;
  // Swimming: the walk gait gives way to a flutter kick behind a leaning torso.
  // Every angle stays inside the standing hitbox envelope (see SWIM).
  const cycle = av.swimCycle || swimCycle(0, 0, 0);
  const swim = cycle.weight;
  const gait = swing * 0.78 * (1 - crouch * 0.6) * (1 - motion.air * 0.9) * (1 - swim);
  // A small asymmetric foot tuck fits inside the standing combat leg envelopes.
  av.lLeg.rotation.x += (gait - motion.air * 0.02 * upright * (1 - swim) - cycle.legTrail - cycle.kick -
    av.lLeg.rotation.x) * poseBlend;
  av.rLeg.rotation.x += (-gait - motion.air * 0.08 * upright * (1 - swim) - cycle.legTrail + cycle.kick -
    av.rLeg.rotation.x) * poseBlend;
  const lean = av.leanT || 0;
  const chest = leanBodyPoint([0, 1.18 - crouch * 0.27 - settle * 0.012, 0], lean, crouch, LEAN_POINT);
  av.torso.position.x += (chest[0] - av.torso.position.x) * poseBlend;
  av.torso.position.y += (chest[1] - av.torso.position.y) * poseBlend;
  av.hips.position.y += ((0.84 - crouch * 0.20 - settle * 0.008) - av.hips.position.y) * poseBlend;
  const head = leanBodyPoint([0, 1.66 - crouch * 0.34, 0], lean, crouch, LEAN_POINT);
  av.head.position.x += (head[0] - av.head.position.x) * poseBlend;
  av.head.position.y += (head[1] - av.head.position.y) * poseBlend;
  av.torso.rotation.z = av.head.rotation.z = av.leanRoll || 0;
  av.torso.rotation.x += (stride * 0.16 * (1 - swim) + crouch * 0.12 - cycle.torsoPitch -
    av.torso.rotation.x) * poseBlend;
  av.torso.rotation.y = (motion.turn * 0.018 - motion.side * 0.008) * upright;
  av.torso.scale.set(1 + motion.breath * 0.004 * upright,
    1 + motion.breath * 0.006 * upright, 1 + motion.breath * 0.01 * upright);
  av.pack.rotation.set(motion.gearPitch * upright, 0, motion.gearRoll * upright);
  av.pouches.rotation.set(-motion.gearPitch * 0.7 * upright, 0, -motion.gearRoll * 0.45 * upright);
  av.hips.rotation.x = -cycle.hipsPitch;
  const prone = av.pronePose || 0;
  for (const [part, y, z, tilt] of [
    [av.head, 0.48, 0, null], [av.torso, 0.3, 0.4, -Math.PI / 2],
    [av.hips, 0.25, 0.8, -Math.PI / 2],
    [av.lLeg, 0.25, 0.85, -Math.PI / 2], [av.rLeg, 0.25, 0.85, -Math.PI / 2],
  ]) {
    if (part === av.lLeg || part === av.rLeg) part.scale.y += (1 - part.scale.y) * prone;
    part.position.y += (y - part.position.y) * prone;
    part.position.z = z * prone;
    if (tilt !== null) part.rotation.x = part.rotation.x * (1 - prone) + tilt * prone;
  }
  poseOperatorLeg(av.lLeg, prone, swing, stride, { weight: swim, kneeFlex: cycle.kneeFlex, kick: cycle.kick * 0.8 });
  poseOperatorLeg(av.rLeg, prone, -swing, stride, { weight: swim, kneeFlex: cycle.kneeFlex, kick: -cycle.kick * 0.8 });
}

export function resetAvatarPose(av) {
  for (const limb of av.limbStates || []) {
    limb.object.position.copy(limb.basePosition);
    limb.object.rotation.copy(limb.baseRotation);
    limb.object.scale.copy(limb.baseScale);
  }
  av.alive = true;
  av.deathT = 0;
  av.deathForcedUntil = 0;
  av.hitT = 0;
  av.speedEst = 0;
  av.runPhase = 0;
  av.reloadPhase = 0;
  av.crouchPose = 0;
  av.pronePose = 0;
  av.swimPose = 0;
  av.swimEffort = 0;
  av.swimPhase = 0;
  av.swimCycle = null;
  av.swimLean = 0;
  av.swimHeadTilt = 0;
  av.swimBob = 0;
  av.leanT = 0;
  av.leanRoll = 0;
  for (const part of [av.head, av.torso, av.hips, av.lLeg, av.rLeg]) part.position.z = 0;
  av.lastImpact = null;
  av.motionSeeded = false;
  av.motion?.reset();
  av.py = null;
  av.lastYaw = null;
  av.airborneHold = 0;
  av.verticalSpeed = 0;
  av.group.visible = true;
  av.group.rotation.set(0, 0, 0);
  // Bastion tiers are scaled whole bodies: the hitbox envelope scales with them.
  av.group.scale.setScalar(av.bodyScale || 1);
  av.torso.position.set(0, 1.18, 0);
  av.torso.rotation.set(0, 0, 0);
  av.torso.scale.set(1, 1, 1);
  av.pack?.rotation.set(0, 0, 0);
  av.pouches?.rotation.set(0, 0, 0);
  av.hips.position.set(0, 0.84, 0);
  av.hips.rotation.set(0, 0, 0);
  av.head.position.set(0, 1.66, 0);
  av.head.rotation.set(0, 0, 0);
  av.lLeg.position.set(-0.16, 0.73, 0);
  av.lLeg.scale.set(1, 1, 1);
  av.lLeg.rotation.set(0, 0, 0);
  av.rLeg.position.set(0.16, 0.73, 0);
  av.rLeg.scale.set(1, 1, 1);
  av.rLeg.rotation.set(0, 0, 0);
  poseOperatorLeg(av.lLeg, 0, 0, 0);
  poseOperatorLeg(av.rLeg, 0, 0, 0);
  restOperatorArms(av);
  av.weaponModel?.resetPose();
  if (av.tag) av.tag.visible = true;
  if (av.hpSpr) av.hpSpr.visible = true;
  for (const limb of av.limbStates || []) {
    limb.object.visible = true;
    limb.velocity.set(0, 0, 0);
    limb.angular.set(0, 0, 0);
  }
  setAvatarOpacity(av, 1);
  setAvatarFlash(av, 0);
}

export function beginAvatarDeath(av, now, impact = null) {
  if (!av.alive) return false;
  av.alive = false;
  av.deathT = 0;
  av.hitT = 0;
  av.speedEst = 0;
  av.motionSeeded = false;
  av.lastImpact = impact ? { ev: impact, until: now + 2200 } : av.lastImpact;
  av.deathForcedUntil = Math.max(av.deathForcedUntil, now + 1420);
  if (av.tag) av.tag.visible = false;
  if (av.hpSpr) av.hpSpr.visible = false;
  // Bake the death location/yaw into the pieces so later snapshots cannot drag them.
  av.weaponModel?.stopDeathEffects?.();
  av.group.updateMatrixWorld(true);
  for (const limb of av.limbStates) {
    limb.object.matrixWorld.decompose(limb.object.position, limb.object.quaternion, limb.object.scale);
  }
  av.group.position.set(0, 0, 0);
  av.group.rotation.set(0, 0, 0);
  av.group.scale.set(1, 1, 1);
  const headshot = !!impact?.hs;
  for (let i = 0; i < av.limbStates.length; i++) {
    const limb = av.limbStates[i];
    const seed = hashInt(`${av.id}|${i}|${headshot ? 1 : 0}`);
    const angle = (seed / 0xffffffff) * Math.PI * 2;
    const radial = 9.5 + ((seed >>> 8) & 255) / 255 * 5.5;
    const boost = headshot && i === 0 ? 1.9 : 1;
    // Shove away from the blast: parts on the far side of the impact fly hardest.
    let bx = 0, by = 0, bz = 0;
    if (Number.isFinite(impact?.vx) && Number.isFinite(impact?.vy) && Number.isFinite(impact?.vz)) {
      const dx = limb.object.position.x - impact.vx, dy = limb.object.position.y - impact.vy, dz = limb.object.position.z - impact.vz;
      const len = Math.hypot(dx, dy, dz) || 1;
      bx = dx / len * 5; by = dy / len * 5 + 2; bz = dz / len * 5;
    }
    prepareDeathPart(limb);
    limb.velocity.set(
      (Math.cos(angle) * radial + bx) * boost,
      ((9 + ((seed >>> 16) & 255) / 255 * 5) + by) * boost,
      (Math.sin(angle) * radial + bz) * boost,
    );
    limb.angular.set(
      (((seed >>> 3) & 15) - 7.5) * 2.6,
      (((seed >>> 11) & 15) - 7.5) * 2.1,
      (((seed >>> 19) & 15) - 7.5) * 2.7,
    );
  }
  setAvatarFlash(av, 0);
  return true;
}

export function updateAvatarDeath(av, dt, t, solidAt = null) {
  for (const limb of av.limbStates) stepDeathPart(limb, Math.max(0, Math.min(dt, 0.1)), solidAt);
}

/**
 * Rebuild the death-fade and hit-flash lists from every material under the
 * seven body joints (cosmetic and role layers included) plus the name tag and
 * hp bar. Cosmetic glow keeps its own emissive, so it never takes the flash.
 */
export function refreshAvatarMaterialLists(avatar) {
  const fades = new Set(), flashes = new Set();
  for (const part of [avatar.torso, avatar.hips, avatar.head, avatar.lLeg, avatar.rLeg, avatar.lArm, avatar.rArm]) {
    part.traverse(object => {
      for (const material of [].concat(object.material || [])) {
        fades.add(material);
        if (material.emissive && !material.userData.cosmeticGlow) flashes.add(material);
      }
    });
  }
  fades.add(avatar.tag.material); fades.add(avatar.hpSpr.material);
  avatar.fadeMaterials = [...fades]; avatar.flashMaterials = [...flashes];
}

function createOperator(id, name) {
  const group = new THREE.Group();
  const suit = new THREE.MeshStandardMaterial({ color: 0x465361, roughness: 0.84, transparent: true });
  const dark = new THREE.MeshStandardMaterial({ color: 0x222c37, roughness: 0.9, transparent: true });
  const armor = new THREE.MeshStandardMaterial({ color: 0xc1bdac, roughness: 0.62, metalness: 0.10, transparent: true });
  const visorMat = new THREE.MeshStandardMaterial({ color: 0xb57134, roughness: 0.22, metalness: 0.35, transparent: true });
  // Cosmetic slots stay stable when the operator's standard finishes change.
  armor.userData.paletteColor = 0x26323b;
  visorMat.userData.paletteColor = 0x6aa5af;
  const accent = new THREE.MeshStandardMaterial({ color: 0xb85029, roughness: 0.85, transparent: true });
  accent.name = 'Armor | rescue orange';
  const variant = hashInt(id) % 3;
  const skin = new THREE.MeshStandardMaterial({ color: [0xc68b67, 0x8c5b42, 0xe0ae87][variant], roughness: 0.92, transparent: true });
  const { torso, hips, head, lLeg, rLeg, lArm, rArm, lElbow, rElbow, lHand, rHand, pack, pouches } =
    buildOperator({ suit, dark, armor, visor: visorMat, skin, accent });
  // Roll outermost, like the leaned hitbox zones: pitch first, then the lean.
  torso.rotation.order = head.rotation.order = 'ZYX';

  const weaponModel = new AvatarWeaponModel();
  weaponModel.setWeapon('rifle');

  const tagCv = document.createElement('canvas');
  tagCv.width = 256;
  tagCv.height = 64;
  const tc = tagCv.getContext('2d');
  const radius = 14;
  tc.fillStyle = 'rgba(8,10,14,.55)';
  tc.beginPath();
  tc.moveTo(16 + radius, 8);
  tc.arcTo(240, 8, 240, 56, radius);
  tc.arcTo(240, 56, 16, 56, radius);
  tc.arcTo(16, 56, 16, 8, radius);
  tc.arcTo(16, 8, 240, 8, radius);
  tc.closePath();
  tc.fill();
  tc.font = 'bold 28px Rajdhani, Arial Narrow, sans-serif';
  tc.textAlign = 'center';
  tc.textBaseline = 'middle';
  tc.lineWidth = 3;
  tc.strokeStyle = '#000';
  // Long names condense to fit inside the pill, stroke included.
  tc.strokeText(name, 128, 33, 212);
  tc.fillStyle = '#fff';
  tc.fillText(name, 128, 33, 212);
  const tagMat = new THREE.SpriteMaterial({
    map: new THREE.CanvasTexture(tagCv), transparent: true, depthTest: true,
  });
  const tag = new THREE.Sprite(tagMat);
  tag.scale.set(1.6, 0.4, 1);
  tag.position.set(0, 2.15, 0);

  const hpCv = document.createElement('canvas');
  hpCv.width = 256;
  hpCv.height = 64;
  const hc = hpCv.getContext('2d');
  const hpTex = new THREE.CanvasTexture(hpCv);
  const hpMat = new THREE.SpriteMaterial({ map: hpTex, transparent: true, depthTest: true });
  const hpSpr = new THREE.Sprite(hpMat);
  hpSpr.scale.set(1.2, 0.3, 1);
  hpSpr.position.set(0, 1.95, 0);

  group.add(torso, hips, head, lLeg, rLeg, lArm, rArm, weaponModel.root, tag, hpSpr);

  function updateHealth(t01) {
    hc.clearRect(0, 0, 256, 64);
    hc.fillStyle = '#10141a';
    hc.fillRect(0, 52, 256, 12);
    hc.fillStyle = t01 > 0.5 ? '#7fd069' : t01 > 0.25 ? '#ffb340' : '#ff3355';
    hc.fillRect(0, 52, Math.max(0, Math.round(256 * t01)), 12);
    hpTex.needsUpdate = true;
  }

  const avatar = {
    id,
    group,
    torso,
    hips,
    head,
    lLeg,
    rLeg,
    lArm,
    rArm,
    lElbow,
    rElbow,
    weaponModel,
    lHand,
    rHand,
    pack,
    pouches,
    motion: new AvatarMotion(hashInt(id) / 0xffffffff * Math.PI * 2),
    variant,
    tag,
    hpSpr,
    limbStates: [],
    speedEst: 0,
    runPhase: 0,
    crouchPose: 0,
    swimPose: 0,
    swimEffort: 0,
    swimPhase: 0,
    swimCycle: null,
    swimLean: 0,
    swimHeadTilt: 0,
    swimBob: 0,
    px: 0,
    pz: 0,
    motionSeeded: false,
    lastHp: null,
    lastImpact: null,
    alive: true,
    bodyScale: 1,
    deathT: 0,
    deathForcedUntil: 0,
    deathSide: (hashInt(id) & 1) ? 1 : -1,
    hitT: 0,
    hitSide: 1,
    team: undefined,
    suitMaterial: suit,
    darkMaterial: dark,
    armorMaterial: armor,
    visorMaterial: visorMat,
    skinMaterial: skin,
    finishes: [accent, visorMat].map(material => ({ material, map: material.map, color: material.color.getHex() })),
    fadeMaterials: [],
    flashMaterials: [],
    updateHealth,
  };
  // Imported materials, including straps and rubber, share the same hit/fade
  // lifecycle as the procedural palette even before a cosmetic is equipped.
  refreshAvatarMaterialLists(avatar);
  resetAvatarPose(avatar);
  avatar.limbStates = [
    { object: head },
    { object: lArm },
    { object: rArm },
    { object: lLeg },
    { object: rLeg },
    { object: torso },
    { object: hips },
    { object: weaponModel.root },
  ].map((limb) => ({
    ...limb,
    basePosition: limb.object.position.clone(),
    baseRotation: limb.object.rotation.clone(),
    baseScale: limb.object.scale.clone(),
    velocity: new THREE.Vector3(),
    angular: new THREE.Vector3(),
  }));
  // Light-volume shading, light floor and rim, fixed before the first compile.
  prepareCharacterTree(group, false);
  return avatar;
}

export function makeAvatar(id, name, team = null) {
  const avatar = createOperator(id, name);
  if (avatar.torso.userData.blenderAsset === 'rivet') bindRivetDetail(avatar);
  setAvatarTeam(avatar, team);
  return avatar;
}

/** Both armories display the authored standard colors under every cosmetic layer. */
export function makeOperatorPreview() {
  const avatar = createOperator('cosmetic-preview', 'OPERATOR');
  avatar.tag.visible = avatar.hpSpr.visible = false;
  avatar.weaponModel.root.visible = false;
  return avatar;
}
