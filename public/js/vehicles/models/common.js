// Shared plumbing for the voxel vehicle models: material defaults, seat and
// mount rig construction from shared/vehicle-defs.js, and the common return
// shape { group, body, mounts, seatAnchors, emitters, ... } VehicleView uses.
import * as THREE from '../../vendor/three.module.js';
import { ModelKit } from '../voxel-model/assemble.js';
import { VOXEL, VoxelPart } from '../voxel-model/dsl.js';
import { createVehicleMaterial, createVehicleGlassMaterial, createRotorBlurMaterial } from '../voxel-model/material.js';
import { modelSeats, mountAnchors } from '../voxel-model/anchors.js';
import { vehicleGeometryKey } from '../voxel-model/geometry-profile.js';

// Models branch on the geometry profile while they author their blueprint:
// `const geo = vehicleGeometryProfile(type); if (geo.round) { ...round parts } else { ...today's voxels }`.
export { vehicleGeometryProfile } from '../voxel-model/geometry-profile.js';

const AXIS = Object.freeze({ x: 0, y: 1, z: 2 });

/**
 * A part for small hardware (the deployables): shapes are given in real metres
 * from `pivot` and meshed with `voxel`-metre cells (the 0.2 m hull grid shrunk
 * about the pivot). A cell belongs to a shape when its centre lies inside it.
 */
export function finePart(name, voxel, pivot = [0, 0, 0]) {
  const grid = pivot.map(n => ((n % VOXEL) + VOXEL) % VOXEL);
  const part = new VoxelPart(name, { pivot, grid });
  part.userData.scale = voxel / VOXEL;
  const base = pivot.map((n, i) => Math.round((n - grid[i]) / VOXEL));
  const fill = (min, max, material, inside = null) => {
    const lo = min.map(n => Math.ceil(n / voxel - 0.5 - 1e-6)), hi = max.map(n => Math.floor(n / voxel - 0.5 + 1e-6));
    for (let x = lo[0]; x <= hi[0]; x++) for (let y = lo[1]; y <= hi[1]; y++) for (let z = lo[2]; z <= hi[2]; z++) {
      if (inside && !inside([(x + 0.5) * voxel, (y + 0.5) * voxel, (z + 0.5) * voxel])) continue;
      part.setCell(base[0] + x, base[1] + y, base[2] + z, material);
    }
  };
  return {
    part,
    box: (min, max, material) => fill(min, max, material),
    /** Cylinder along `axis`; `inner` bores it out. */
    cyl(centre, radius, length, axis, material, inner = 0) {
      const a = AXIS[axis], half = [radius, radius, radius];
      half[a] = length / 2;
      fill(centre.map((n, i) => n - half[i]), centre.map((n, i) => n + half[i]), material, p => {
        const r = Math.hypot(...p.map((n, i) => (i === a ? 0 : n - centre[i])));
        return r <= radius && r >= inner;
      });
    },
    /** A round bar from `a` to `b` (legs, arms, wires). */
    rod(a, b, radius, material) {
      const d = b.map((n, i) => n - a[i]), length = d.reduce((sum, n) => sum + n * n, 0) || 1;
      fill(a.map((n, i) => Math.min(n, b[i]) - radius), a.map((n, i) => Math.max(n, b[i]) + radius), material, p => {
        const t = Math.max(0, Math.min(1, p.reduce((sum, n, i) => sum + (n - a[i]) * d[i], 0) / length));
        return Math.hypot(...p.map((n, i) => n - a[i] - d[i] * t)) <= radius;
      });
    },
  };
}

/** Materials for one hull: shared program, per-hull uniforms. */
export function vehicleMaterials(options = {}) {
  return {
    material: options.material?.isMaterial ? options.material : createVehicleMaterial(),
    glass: options.glass?.isMaterial && options.glass.transparent ? options.glass : createVehicleGlassMaterial(),
    blur: options.blur?.isMaterial ? options.blur : createRotorBlurMaterial(),
  };
}

/**
 * Lazily built, team-independent voxel parts per type and geometry profile (a blueprint authored
 * under one profile never serves another: the key carries vehicleGeometryKey(type)).
 */
const blueprints = new Map();
export function blueprint(type, build) {
  const key = `${type}|${vehicleGeometryKey(type)}`;
  let parts = blueprints.get(key);
  if (!parts) { parts = build(); blueprints.set(key, parts); }
  return parts;
}
/** Forget the blueprints of the types `matchType(type)` accepts (titanfall on leaving the match). */
export function forgetBlueprints(matchType) {
  for (const key of [...blueprints.keys()]) if (matchType(key.slice(0, key.lastIndexOf('|')))) blueprints.delete(key);
}
export const blueprintCount = () => blueprints.size;

export function createKit(type, options = {}) {
  const team = options.team === 'alpha' || options.team === 'bravo' ? options.team : 'neutral';
  const materials = vehicleMaterials(options);
  return { kit: new ModelKit(type, team, materials), materials, team };
}

/**
 * Seat anchors from the def: hull seats under `body`, turret seats under
 * `turret`. Returns { seatId: Object3D } with userData.seat set.
 */
export function buildSeatAnchors(kit, type, { body, turret = null }) {
  const anchors = {};
  for (const seat of modelSeats(type)) {
    const parent = seat.frame === 'turret' && turret ? turret : body;
    const anchor = kit.anchor(parent, `${type}-seat-${seat.id}`, seat.position);
    anchor.userData.seatId = seat.id;
    anchor.userData.seat = seat;
    anchors[seat.id] = anchor;
  }
  return anchors;
}

/**
 * Mount rigs. `nodes[mountId]` supplies { yawNode, pitchNode, recoilNode? }
 * built by the model; muzzles are placed from the def (pivot + muzzle length
 * along -Z of the pitch node, or the pod/rail sides of fixed mounts).
 */
export function buildMounts(kit, type, nodes) {
  const mounts = {};
  for (const anchor of mountAnchors(type)) {
    const rig = nodes[anchor.mountId];
    if (!rig) throw new Error(`${type} model has no rig for mount ${anchor.key}`);
    const { yawNode, pitchNode } = rig;
    const muzzles = [];
    if (anchor.sides) {
      // Fixed pods and rails fire from the side point itself; an aimed twin
      // mount (the AA's guns) from each barrel's tip, `muzzle` ahead of it.
      anchor.sides.forEach((side, i) => {
        const recoilParent = Array.isArray(rig.recoilNodes) && rig.recoilNodes[i] ? rig.recoilNodes[i] : rig.recoilNode;
        muzzles.push(kit.anchor(anchor.fixed ? pitchNode : recoilParent || pitchNode,
          `${type}-${anchor.mountId}-muzzle-${i}`, anchor.fixed ? side : [side[0], side[1], side[2] - anchor.muzzle]));
      });
    } else {
      const pivot = anchor.pivot;
      const point = anchor.fixed ? pivot : [pivot[0], pivot[1], pivot[2] - anchor.muzzle];
      muzzles.push(kit.anchor(rig.recoilNode || pitchNode, `${type}-${anchor.mountId}-muzzle`, point));
    }
    mounts[anchor.key] = {
      key: anchor.key, seatId: anchor.seatId, mountId: anchor.mountId,
      yawNode, pitchNode, recoilNode: rig.recoilNode || null,
      recoilNodes: Array.isArray(rig.recoilNodes) && rig.recoilNodes.length ? rig.recoilNodes : null,
      spinNode: rig.spinNode || null,
      recoilTravel: Number.isFinite(rig.recoilTravel) ? rig.recoilTravel : null,
      recoilReturn: Number.isFinite(rig.recoilReturn) ? rig.recoilReturn : null,
      hullRock: Number.isFinite(rig.hullRock) ? rig.hullRock : null,
      muzzle: muzzles[0], muzzles,
      fixed: anchor.fixed, slavedTo: anchor.slavedTo, frame: anchor.frame, yawLimit: anchor.yawLimit,
      grips: rig.grips || null, recoil: 0,
    };
  }
  return mounts;
}

/** A light emitter anchor (headlight, tail, nav, strobe) for VehicleFx sprites. */
export function lightAnchor(kit, parent, kind, point, direction = [0, 0, -1]) {
  const node = kit.anchor(parent, `light-${kind}`, point);
  node.userData.light = kind;
  node.userData.direction = direction;
  return { node, kind, direction };
}

/** Compose the common model result. */
export function finishModel(kit, fields) {
  const stats = kit.stats();
  const model = {
    type: kit.type, team: kit.team, kit,
    group: kit.group, hull: kit.group,
    stats,
    setWreck: wreck => kit.setWreck(!!wreck),
    fragmentSources: () => kit.fragmentSources(),
    fragmentGeometry: source => kit.fragmentGeometry(source),
    animate: () => {},
    ...fields,
  };
  model.operatorSeats = model.seatAnchors;
  model.seatMounts = model.seatAnchors;
  return model;
}

/** Instance transform helper: position + Euler. */
export function instanceTransform(position, euler = null) {
  return { position, quaternion: euler ? new THREE.Quaternion().setFromEuler(new THREE.Euler(...euler, 'YXZ')) : null };
}
