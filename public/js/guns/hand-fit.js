// First-person grip fitting: seats the Blender support glove on its weapon and re-curls the
// finger stalls around it. The table in hand-fits.js is generated offline from the built gun
// meshes (tools/fit-hand-grips.mjs); this module only applies it. The trigger hand keeps the
// pose the gun builder gave it. Remote avatars keep the shared anchors in
// shared/avatar-hands.js and never run this.
import * as THREE from '../vendor/three.module.js';
import { createBlenderParts } from '../engine/blender-assets.js';
import { HAND_FITS } from './hand-fits.js';

const RAD = Math.PI / 180;
// Guns whose built trigger hand sits below its grip: how far it moves up (gun-local metres).
const TRIGGER_LIFT = Object.freeze({ mgl: 0.06, thunderbolt: 0.05, bubble: 0.05 });
// Half widths of the skinning blend at the knuckle and the two finger joints.
const BLEND = [0.008, 0.0065, 0.0065];

const smooth = (t) => { const c = Math.min(1, Math.max(0, t)); return c * c * (3 - 2 * c); };
const _ab = new THREE.Vector3();
const _ap = new THREE.Vector3();

/** Rest description of one pose's five chains (four fingers, then the thumb). */
export function restChains(skeleton) {
  return skeleton.map((source, index) => {
    const points = source.points.map(p => new THREE.Vector3().fromArray(p));
    const dirs = [0, 1, 2].map(k => points[k + 1].clone().sub(points[k]).normalize());
    const lengths = [0, 1, 2].map(k => points[k].distanceTo(points[k + 1]));
    const thumb = index === 4;
    const lateral = new THREE.Vector3().fromArray(source.lateral).normalize();
    // Joint bends: flexion measured in the finger's own plane, from straight ahead toward the palm.
    const ahead = new THREE.Vector3(lateral.z, 0, -lateral.x);
    let previous = 0;
    const bends = dirs.map((d) => {
      const angle = Math.atan2(-d.y, d.dot(ahead)) / RAD;
      let bend = angle - previous;
      while (bend < -90) bend += 360;
      previous += bend;
      return bend;
    });
    // The stall is rooted inside the palm: a lead-in segment keeps those vertices with the hand.
    const root = thumb ? points[0].clone().addScaledVector(dirs[0], -0.012)
      : points[0].clone().add(new THREE.Vector3(0, -0.001, 0.016));
    const tip = points[3].clone().addScaledVector(dirs[2], 0.009);
    return { thumb, points, dirs, lengths, radii: source.radii, lateral, bends, root, tip };
  });
}

/** Joint positions and segment rotations of `chain` for absolute joint bends or thumb directions. */
export function poseChain(chain, target) {
  const rotations = [];
  let flex = 0;
  for (let k = 0; k < 3; k++) {
    const q = new THREE.Quaternion();
    if (chain.thumb) q.setFromUnitVectors(chain.dirs[k], _ab.fromArray(target[k]).normalize());
    else {
      flex += (target[k] - chain.bends[k]) * RAD;
      q.setFromAxisAngle(chain.lateral, -flex);
    }
    rotations.push(q);
  }
  const joints = [chain.points[0].clone()];
  for (let k = 0; k < 3; k++) {
    joints.push(chain.points[k + 1].clone().sub(chain.points[k]).applyQuaternion(rotations[k]).add(joints[k]));
  }
  return { joints, rotations };
}

/** Closest station of `v` on a rest chain: arc length from the knuckle and clearance to the surface. */
function locate(chain, v, out) {
  const path = [chain.root, ...chain.points.slice(0, 4), chain.tip];
  let arc = -chain.root.distanceTo(chain.points[0]);
  out.excess = Infinity;
  for (let k = 0; k + 1 < path.length; k++) {
    _ab.subVectors(path[k + 1], path[k]);
    _ap.subVectors(v, path[k]);
    const length = _ab.length();
    const t = Math.min(1, Math.max(0, _ap.dot(_ab) / (length * length || 1)));
    const distance = _ap.addScaledVector(_ab, -t).length();
    const index = Math.min(3, Math.max(0, k - 1));
    const radius = chain.radii[index];
    if (distance - radius < out.excess) {
      out.excess = distance - radius;
      out.distance = distance;
      out.radius = radius;
      out.arc = arc + t * length;
    }
    arc += length;
  }
  return out;
}

function skinOne(chain, pose, v, n, station, outV, outN) {
  const s1 = chain.lengths[0], s2 = s1 + chain.lengths[1];
  const half0 = chain.thumb ? 0.014 : BLEND[0];
  const a0 = smooth((station.arc + half0) / (2 * half0));
  const a1 = smooth((station.arc - s1 + BLEND[1]) / (2 * BLEND[1]));
  const a2 = smooth((station.arc - s2 + BLEND[2]) / (2 * BLEND[2]));
  // Fade out sideways, so palm skin beside a stall stays with the palm.
  const reach = 1 - smooth((station.distance - station.radius * 1.15) / (station.radius * 0.75));
  const weights = [(a0 - a1) * reach, (a1 - a2) * reach, a2 * reach];
  const rest = 1 - weights[0] - weights[1] - weights[2];
  outV.copy(v).multiplyScalar(rest);
  outN.copy(n).multiplyScalar(rest);
  for (let k = 0; k < 3; k++) {
    if (weights[k] <= 0) continue;
    outV.addScaledVector(_ap.subVectors(v, chain.points[k]).applyQuaternion(pose.rotations[k]).add(pose.joints[k]), weights[k]);
    outN.addScaledVector(_ab.copy(n).applyQuaternion(pose.rotations[k]), weights[k]);
  }
}

/** Skinned copy of one glove geometry for the posed chains; the source is left untouched. */
export function curlGeometry(source, chains, poses) {
  const geometry = source.clone();
  geometry.userData = {};                     // a copy belongs to this gun, not to the page
  const position = geometry.attributes.position, normal = geometry.attributes.normal;
  const v = new THREE.Vector3(), n = new THREE.Vector3();
  const first = new THREE.Vector3(), firstN = new THREE.Vector3();
  const second = new THREE.Vector3(), secondN = new THREE.Vector3();
  const stations = chains.map(() => ({}));
  for (let i = 0; i < position.count; i++) {
    v.fromBufferAttribute(position, i);
    n.fromBufferAttribute(normal, i);
    let best = -1, next = -1;
    for (let c = 0; c < chains.length; c++) {
      const station = locate(chains[c], v, stations[c]);
      if (station.excess > station.radius * 0.9) continue;
      if (best < 0 || station.excess < stations[best].excess) { next = best; best = c; }
      else if (next < 0 || station.excess < stations[next].excess) next = c;
    }
    if (best < 0) continue;
    skinOne(chains[best], poses[best], v, n, stations[best], first, firstN);
    // Webbing between two stalls follows both, so differing curls do not tear it.
    if (next >= 0 && stations[best].arc < 0.012) {
      const share = 0.5 * Math.max(0, 1 - (stations[next].excess - stations[best].excess) / 0.003);
      if (share > 0) {
        skinOne(chains[next], poses[next], v, n, stations[next], second, secondN);
        first.lerp(second, share);
        firstN.lerp(secondN, share);
      }
    }
    firstN.normalize();
    position.setXYZ(i, first.x, first.y, first.z);
    normal.setXYZ(i, firstN.x, firstN.y, firstN.z);
  }
  position.needsUpdate = true;
  normal.needsUpdate = true;
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  return geometry;
}

/** The glove skeleton and meshes of one authored pose, sharing the page-owned templates. */
export function glovePose(pose) {
  const part = createBlenderParts('hands', { names: [pose], materialFor: material => material })?.[pose];
  if (!part?.userData.skeleton) return null;
  const geometries = new Map(part.children.map(mesh => [mesh.material.userData.partMaterial, mesh.geometry]));
  return { skeleton: part.userData.skeleton, geometries };
}

// Per fitted glove group: the geometry and orientation it was built with, and the seated ones.
const SEATS = new WeakMap();
// Share of the way off the gun at which the curled fingers give way to the authored ones.
const OPEN_AT = 0.35;

function seatOf(group) {
  let seat = SEATS.get(group);
  if (!seat) {
    seat = {
      authored: group.quaternion.clone(), authoredSize: Math.abs(group.scale.y),
      seated: new THREE.Quaternion(), size: 1,
      meshes: group.children.filter(mesh => mesh.isMesh).map(mesh => ({ mesh, open: mesh.geometry, curled: null })),
    };
    SEATS.set(group, seat);
  }
  return seat;
}

/** Seat one glove group by a table entry: pose geometry, transform and finger curl. */
export function fitGlove(group, entry) {
  if (!group || !entry || group.userData.blenderAsset !== 'hands') return false;
  const pose = glovePose(entry.pose);
  if (!pose) return false;
  const chains = restChains(pose.skeleton);
  const poses = chains.map((chain, i) => poseChain(chain, i < 4 ? entry.curl[i] : entry.thumb));
  const seat = seatOf(group);
  const mirror = Math.sign(group.scale.x) || 1;
  group.position.fromArray(entry.p);
  group.quaternion.fromArray(entry.q);
  group.scale.set(mirror * entry.s, entry.s, entry.s);
  group.userData.handPose = entry.pose;
  seat.seated.copy(group.quaternion);
  seat.size = entry.s;
  for (const part of seat.meshes) {
    // Skins swap materials, so the slot is remembered on the mesh before the first fit.
    const slot = part.mesh.userData.partMaterial ||= part.mesh.material.userData.partMaterial;
    const source = pose.geometries.get(slot);
    if (!source) continue;
    part.curled?.dispose();
    part.mesh.geometry = part.curled = curlGeometry(source, chains, poses);
  }
  return true;
}

/**
 * Reload choreography lifts the support glove off the gun and was tuned on the authored glove:
 * `blend` 0 is seated on the weapon, 1 the authored orientation, size and finger curl. The
 * glove's position stays with the caller. Unfitted gloves (remote avatars) are left alone.
 */
export function loosenGlove(group, blend) {
  const seat = SEATS.get(group);
  if (!seat) return;
  const mirror = Math.sign(group.scale.x) || 1;
  const size = seat.size + (seat.authoredSize - seat.size) * blend;
  group.quaternion.slerpQuaternions(seat.seated, seat.authored, blend);
  group.scale.set(mirror * size, size, size);
  for (const part of seat.meshes) part.mesh.geometry = blend < OPEN_AT && part.curled || part.open;
}

/**
 * Seat the hands of a built first-person gun. `grip` is the mounted foregrip attachment:
 * anything but 'standard' moves the support hand onto it.
 */
export function fitHands(model, weaponId, grip = 'standard') {
  if (!model?.root) return;
  const fit = HAND_FITS[weaponId];
  const variant = grip !== 'standard' && fit?.foregrip ? 'foregrip' : 'support';
  if (model.handFit === variant) return;
  if (!model.handFit) {
    const trigger = model.root.getObjectByName('hand_r');
    if (trigger?.userData.blenderAsset === 'hands') trigger.position.y += TRIGGER_LIFT[weaponId] || 0;
  }
  model.handFit = variant;
  const left = model.root.getObjectByName('hand_l');
  if (!fitGlove(left, fit?.[variant])) return;
  // Reload choreography keeps its own copy of the resting support hand.
  const reload = model.extra.userData.reloadHand;
  if (reload?.hand === left) {
    reload.position.copy(left.position);
    reload.quaternion.copy(left.quaternion);
  }
}
