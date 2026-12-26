/**
 * Automated defences: MG and AT turrets, mine fields, ammo crates, the tesla coil, the flame
 * turret, the mortar pit and the railgun (and the beam of the tank's railgun).
 *
 * What stands comes from the structure rows of ctx.state (hp, stage), what happens from the fx
 * entries of server/.../invasion/structures/kinds/:
 *   ['turret_aim', id, unitNumber]                              target of a turret (0: none)
 *   ['turret_shot', id, fx, fy, fz, tx, ty, tz, hitUnit, ms]    one round; ms > 0: it flies that long
 *   ['mine_boom', id, index, x, y, z]                           one mine of a field went off
 *   ['crate_use', id]                                           a crate served somebody
 *   ['tesla_arc', id, [x, y, z, ...], [unitNumber, ...]]        discharge: coil, then each struck unit
 *   ['flame_jet', id, yaw, pitch, firing]                       aim of a flame turret, 1 while it sprays
 *   ['flame_burn', ms, unitNumber, ...]                         units that burn for `ms`
 *   ['mortar_down', tx, ty, tz, x, y, z]                       that shell is shot down at (x, y, z)
 *   ['mortar_fire', id, fx, fy, fz, tx, ty, tz, ms, radius]     one shell, landing after `ms`
 *   ['rail_charge', id, ms]                                     a railgun charges for `ms` (0: cancelled)
 *   ['rail_beam', fx, fy, fz, tx, ty, tz, source]               one rail shot; source: structure id, 0 for a tank
 *   ['tower_mod', id, slot]                                     a field module was fitted (the row's slot follows)
 * The voxels of a turret or crate are its solid core; the meshes here enclose them. How a tower goes up and a
 * module goes on is fx/assembly.js, what the modules look like fx/defence-mods.js.
 */
import * as THREE from '../../vendor/three.module.js';
import { patchCharacterMaterial } from '../../engine/character-light.js';
import { merge } from '../units/kit.js';
import { P, box, capsule, cyl, torus, tube } from './defence-kit.js';
import { STATE_WIDTH, createDefenceBatch } from './defence-batch.js';
import { disposeModGeometry, modGeometry } from './defence-mods.js';
import { createAssembly } from './assembly.js';
import { TOWER_MODS, towerMod } from '../../../../shared/invasion/tower-mods.js';
import { BUILD_CATALOG, buildFootprint, buildShape, isWallMountSupport, isWallMountable } from '../../../../shared/invasion/build.js';
import { unitIdFor } from '../../../../shared/invasion/wire.js';

const FACING_YAW = [-Math.PI / 2, Math.PI, Math.PI / 2, 0];
const TURRETS = {
  mgturret: { pivotY: 3.55, turn: 5, kick: 0.13, settle: 16, top: 3.7, blast: 2.6 },
  atturret: { pivotY: 3.5, turn: 2.2, kick: 0.55, settle: 5.5, top: 4, blast: 4 },
  flame: { pivotY: 4.25, turn: 3.4, kick: 0.06, settle: 10, top: 4.7, blast: 4.4 },
  mortar: { pivotY: 1.3, turn: 2.6, kick: 0.5, settle: 3.2, top: 2.7, blast: 4.6 },
  railgun: { pivotY: 3.7, turn: 1.7, kick: 0.6, settle: 3.4, top: 4.6, blast: 4.8 },
};
/** Muzzle of the railgun in front of its trunnion; matches RAIL_SPEC.muzzle on the server. */
const RAIL_MUZZLE = 4.3;
const RAIL_BEAM_LIFE = 0.75;
const TESLA = { top: 6.5, blast: 3.8 };
/** [orb, halo] of the coil by damage stage: blue, amber once cracked, red when it is about to break. */
const TESLA_GLOW = [[0xbff4ff, 0x3aa8ff], [0xfff0c0, 0xffa321], [0xffb8a6, 0xff2f12]];
/** Range and half angle of the flame cone; matches FLAME_SPEC on the server. */
const FLAME_REACH = 17, FLAME_HALF = 0.38;
/** [length, width] of the three nested cones of the jet, as shares of its reach. */
const JET_CONES = [[0.55, 0.09], [0.82, 0.19], [1, 0.3]];
/** Elevation of the mortar tube. */
const MORTAR_PITCH = 1.16;
/** Mine offsets from the field centre; matches MINE_SPEC.layout on the server. */
const MINE_LAYOUT = [[0, 0], [-0.95, -0.95], [0.95, -0.95], [-0.95, 0.95], [0.95, 0.95]];
const MINE_HP = 40;
const EFFECT_RANGE = 110;

function mgParts() {
  const base = [
    box(P.bagDark, 2.14, 2.06, 2.14, { at: [0, 1.02, 0], bevel: 0.16, seg: 2 }),
    box(P.concreteDark, 2.5, 0.22, 2.5, { at: [0, 0.1, 0], bevel: 0.08 }),
    box(P.steel, 2.22, 0.12, 2.22, { at: [0, 2.1, 0], bevel: 0.05 }),
  ];
  // Sandbag courses on all four faces, staggered like masonry.
  for (let row = 0; row < 6; row++) {
    const y = 0.34 + row * 0.31, shift = row & 1 ? 0.34 : 0;
    for (let side = 0; side < 4; side++) {
      for (let k = 0; k < 3; k++) {
        const t = -0.68 + k * 0.68 + shift - 0.17, len = 0.3;
        const along = Math.max(-0.82, Math.min(0.82, t));
        const out = 1.11;
        const at = side < 2 ? [along, y, side ? out : -out] : [side === 2 ? out : -out, y, along];
        base.push(capsule((row + k) % 3 ? P.bag : P.bagDark, 0.17, len, { axis: side < 2 ? 'x' : 'z', at, seg: 8 }));
      }
    }
  }
  base.push(cyl(P.steel, 0.26, 1.12, { at: [0, 2.7, 0], seg: 12 }), cyl(P.gun, 0.42, 0.14, { at: [0, 2.22, 0] }),
    cyl(P.gun, 0.36, 0.12, { at: [0, 3.18, 0] }));
  for (let i = 0; i < 3; i++) {
    const a = i * Math.PI * 2 / 3;
    base.push(tube(P.oliveDark, [Math.cos(a) * 0.95, 2.14, Math.sin(a) * 0.95], [Math.cos(a) * 0.24, 3.0, Math.sin(a) * 0.24], 0.06));
  }
  const yaw = [
    cyl(P.oliveDark, 0.5, 0.16, { at: [0, 3.31, 0], bevel: 0.04 }),
    box(P.olive, 0.14, 0.5, 0.5, { at: [-0.42, 3.55, 0.02], bevel: 0.05 }),
    box(P.olive, 0.14, 0.5, 0.5, { at: [0.42, 3.55, 0.02], bevel: 0.05 }),
  ];
  // Pitch part: authored around the trunnion (origin), forward -Z.
  const pitch = [
    box(P.olive, 0.68, 0.42, 0.98, { at: [0, 0, 0.06], bevel: 0.09, seg: 2 }),
    box(P.oliveDark, 1.2, 0.7, 0.09, { at: [0, 0.06, -0.4], rot: [-0.16, 0, 0], bevel: 0.035 }),
    box(P.yellow, 1.0, 0.07, 0.1, { at: [0, 0.34, -0.455], rot: [-0.16, 0, 0], bevel: 0.02 }),
    cyl(P.gun, 0.25, 0.3, { axis: 'x', at: [0.55, -0.02, 0.18], bevel: 0.05 }),
    box(P.gun, 0.22, 0.2, 0.34, { at: [-0.2, 0.32, -0.08], bevel: 0.05 }),
    cyl(P.lens, 0.07, 0.05, { axis: 'z', at: [-0.2, 0.32, -0.27] }),
    tube(P.brass, [0.32, -0.02, 0.18], [0.2, 0.02, -0.1], 0.06),
  ];
  const barrel = [];
  for (const x of [-0.14, 0.14]) {
    barrel.push(cyl(P.gun, 0.055, 0.86, { axis: 'z', at: [x, 0, -0.83], seg: 10 }),
      cyl(P.steel, 0.085, 0.32, { axis: 'z', at: [x, 0, -0.58], seg: 10 }),
      cyl(P.steel, 0.08, 0.14, { axis: 'z', at: [x, 0, -1.2], seg: 10 }));
  }
  barrel.push(box(P.gun, 0.4, 0.08, 0.09, { at: [0, 0, -1.02], bevel: 0.02 }));
  return { base: merge(base), yaw: merge(yaw), pitch: merge(pitch), barrel: merge(barrel) };
}

function atParts() {
  const base = [
    box(P.concrete, 3.16, 2.08, 3.16, { at: [0, 1.03, 0], bevel: 0.17, seg: 2 }),
    box(P.concreteDark, 3.6, 0.28, 3.6, { at: [0, 0.12, 0], bevel: 0.1 }),
    cyl(P.steel, 1.38, 0.2, { at: [0, 2.15, 0], seg: 28, bevel: 0.05 }),
  ];
  for (const s of [-1, 1]) {
    // Sloped buttresses on the flanks and a hazard band around the top edge.
    base.push(box(P.concreteDark, 0.55, 1.7, 2.3, { at: [s * 1.72, 0.82, 0], rot: [0, 0, s * 0.3], bevel: 0.12 }));
    base.push(box(P.yellow, 3.0, 0.14, 0.07, { at: [0, 1.82, s * 1.6], bevel: 0.025 }));
    base.push(box(P.yellow, 0.07, 0.14, 3.0, { at: [s * 1.6, 1.82, 0], bevel: 0.025 }));
    for (const x of [-0.8, 0.8]) base.push(box(P.gun, 0.7, 0.16, 0.09, { at: [x, 1.3, s * 1.59], bevel: 0.03 }));
  }
  const yaw = [
    box(P.olive, 2.15, 1.38, 2.35, { at: [0, 2.93, 0.25], bevel: 0.32, seg: 2 }),
    box(P.oliveDark, 2.45, 0.5, 2.1, { at: [0, 2.5, 0.3], bevel: 0.14 }),
    cyl(P.oliveDark, 0.42, 0.32, { at: [0.5, 3.7, 0.55], bevel: 0.08, seg: 16 }),
    cyl(P.gun, 0.3, 0.07, { at: [-0.55, 3.64, 0.5], seg: 16 }),
    tube(P.gun, [-0.85, 3.55, 1.1], [-0.92, 5.0, 1.25], 0.025),
    box(P.gun, 0.3, 0.3, 0.6, { at: [1.2, 3.25, -0.2], bevel: 0.08 }),
    cyl(P.lens, 0.1, 0.06, { axis: 'z', at: [1.2, 3.25, -0.53] }),
    box(P.gun, 0.3, 0.3, 0.6, { at: [-1.2, 3.25, -0.2], bevel: 0.08 }),
    cyl(P.lens, 0.1, 0.06, { axis: 'z', at: [-1.2, 3.25, -0.53] }),
  ];
  const pitch = [
    box(P.oliveDark, 0.92, 0.74, 0.62, { at: [0, 0, -1.02], bevel: 0.2, seg: 2 }),
    cyl(P.steel, 0.23, 0.5, { axis: 'z', at: [0, 0, -1.42], bevel: 0.05 }),
  ];
  const barrel = [
    cyl(P.gun, 0.13, 1.75, { axis: 'z', at: [0, 0, -1.85], seg: 14 }),
    cyl(P.steel, 0.17, 0.42, { axis: 'z', at: [0, 0, -1.78], seg: 14, bevel: 0.04 }),
    box(P.gun, 0.42, 0.3, 0.42, { at: [0, 0, -2.62], bevel: 0.08 }),
    box(P.yellow, 0.46, 0.07, 0.1, { at: [0, 0, -2.4], bevel: 0.02 }),
  ];
  return { base: merge(base), yaw: merge(yaw), pitch: merge(pitch), barrel: merge(barrel) };
}

function crateParts() {
  // Across local X (2 m), along local Z (1 m).
  const base = [
    box(P.olive, 2.1, 1.07, 1.12, { at: [0, 0.525, 0], bevel: 0.11, seg: 2 }),
    box(P.oliveDark, 2.16, 0.07, 1.18, { at: [0, 0.8, 0], bevel: 0.03 }),
    box(P.oliveDark, 2.16, 0.1, 1.18, { at: [0, 0.08, 0], bevel: 0.03 }),
  ];
  for (const x of [-0.72, 0.72]) {
    base.push(box(P.oliveDark, 0.14, 1.12, 1.19, { at: [x, 0.54, 0], bevel: 0.04 }));
    base.push(box(P.brass, 0.14, 0.2, 0.07, { at: [x, 0.78, -0.62], bevel: 0.02 }));
    base.push(box(P.brass, 0.14, 0.2, 0.07, { at: [x, 0.78, 0.62], bevel: 0.02 }));
  }
  for (const s of [-1, 1]) {
    base.push(box(P.cross, 0.46, 0.14, 0.04, { at: [0, 0.45, s * 0.575], bevel: 0.015 }));
    base.push(box(P.cross, 0.14, 0.46, 0.04, { at: [0, 0.45, s * 0.575], bevel: 0.015 }));
  }
  base.push(box(P.cross, 0.6, 0.04, 0.18, { at: [0, 1.075, 0], bevel: 0.015 }),
    box(P.cross, 0.18, 0.04, 0.6, { at: [0, 1.075, 0], bevel: 0.015 }),
    tube(P.gun, [0.92, 1.0, 0.4], [0.92, 2.1, 0.4], 0.025));
  return { base: merge(base) };
}

function mineParts() {
  return { base: merge([
    cyl(P.olive, 0.3, 0.13, { at: [0, 0.065, 0], bevel: 0.04, seg: 18 }),
    cyl(P.oliveDark, 0.21, 0.06, { at: [0, 0.155, 0], bevel: 0.02, seg: 16 }),
    torus(P.gun, 0.27, 0.025, { at: [0, 0.13, 0], seg: 20 }),
    box(P.yellow, 0.07, 0.03, 0.13, { at: [0, 0.14, -0.245], bevel: 0.01 }),
  ]) };
}

/** Additive light that leaves the target's alpha alone: overlapping layers would push it past 1 and the post chain draws that black. */
const GLOW = Object.freeze({ blending: THREE.CustomBlending, blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneFactor,
  blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor });

function teslaParts() {
  const base = [
    box(P.steel, 2.16, 2.06, 2.16, { at: [0, 1.03, 0], bevel: 0.17, seg: 2 }),
    box(P.concreteDark, 2.6, 0.24, 2.6, { at: [0, 0.11, 0], bevel: 0.09 }),
    cyl(P.gun, 0.98, 0.16, { at: [0, 2.13, 0], seg: 28, bevel: 0.04 }),
    cyl(P.ceramic, 0.66, 0.2, { at: [0, 2.3, 0], seg: 24, bevel: 0.07 }),
    cyl(P.ceramic, 0.48, 0.2, { at: [0, 2.5, 0], seg: 24, bevel: 0.07 }),
    cyl(P.ceramic, 0.62, 0.2, { at: [0, 2.7, 0], seg: 24, bevel: 0.07 }),
    cyl(P.gun, 0.27, 3, { at: [0, 4.3, 0], seg: 16 }),
    cyl(P.ceramic, 0.5, 0.22, { at: [0, 5.64, 0], seg: 24, bevel: 0.08 }),
    torus(P.steel, 0.82, 0.27, { at: [0, 5.92, 0], seg: 32 }),
    torus(P.volt, 0.82, 0.05, { at: [0, 6.21, 0], seg: 32 }),
  ];
  for (let i = 0; i < 19; i++) base.push(torus(P.copper, 0.38, 0.075, { at: [0, 2.94 + i * 0.138, 0], seg: 18 }));
  for (let i = 0; i < 3; i++) {
    const a = i * Math.PI * 2 / 3;
    base.push(tube(P.brass, [Math.cos(a) * 0.72, 5.95, Math.sin(a) * 0.72], [Math.cos(a) * 0.2, 6.3, Math.sin(a) * 0.2], 0.055));
  }
  for (const x of [-1, 1]) for (const z of [-1, 1]) {
    base.push(cyl(P.ceramic, 0.2, 0.86, { at: [x * 0.8, 2.56, z * 0.8], seg: 14, bevel: 0.06 }),
      cyl(P.brass, 0.23, 0.12, { at: [x * 0.8, 3.02, z * 0.8], seg: 14, bevel: 0.03 }),
      torus(P.volt, 0.21, 0.03, { at: [x * 0.8, 2.72, z * 0.8], seg: 16 }),
      tube(P.copper, [x * 0.8, 3.08, z * 0.8], [x * 0.33, 3.35, z * 0.33], 0.04));
  }
  for (const s of [-1, 1]) {
    base.push(box(P.yellow, 1.9, 0.13, 0.07, { at: [0, 1.78, s * 1.1], bevel: 0.025 }),
      box(P.yellow, 0.07, 0.13, 1.9, { at: [s * 1.1, 1.78, 0], bevel: 0.025 }),
      box(P.volt, 1.1, 0.07, 0.05, { at: [0, 1.2, s * 1.1], bevel: 0.015 }),
      box(P.volt, 0.05, 0.07, 1.1, { at: [s * 1.1, 1.2, 0], bevel: 0.015 }));
  }
  return { base: merge(base) };
}

function flameParts() {
  const base = [
    box(P.concrete, 2.16, 3.06, 2.16, { at: [0, 1.52, 0], bevel: 0.19, seg: 2 }),
    box(P.concreteDark, 2.6, 0.26, 2.6, { at: [0, 0.12, 0], bevel: 0.1 }),
    cyl(P.steel, 0.98, 0.18, { at: [0, 3.14, 0], seg: 26, bevel: 0.05 }),
  ];
  for (const s of [-1, 1]) {
    base.push(capsule(P.tank, 0.36, 1.65, { at: [s * 1.36, 1.55, 0.15], seg: 14 }),
      torus(P.gun, 0.37, 0.045, { at: [s * 1.36, 1.05, 0.15], seg: 18 }),
      torus(P.gun, 0.37, 0.045, { at: [s * 1.36, 2.05, 0.15], seg: 18 }),
      tube(P.brass, [s * 1.36, 2.7, 0.15], [s * 1.05, 3.3, 0.15], 0.07),
      tube(P.brass, [s * 1.05, 3.3, 0.15], [s * 0.5, 3.55, 0.15], 0.07),
      box(P.yellow, 1.95, 0.14, 0.07, { at: [0, 2.72, s * 1.1], bevel: 0.025 }),
      box(P.gun, 0.95, 0.2, 0.08, { at: [0, 2.2, s * 1.09], bevel: 0.03 }));
  }
  const yaw = [
    cyl(P.oliveDark, 0.72, 0.26, { at: [0, 3.34, 0], seg: 22, bevel: 0.06 }),
    box(P.olive, 1.24, 0.92, 1.35, { at: [0, 3.88, 0.28], bevel: 0.26, seg: 2 }),
    box(P.olive, 0.17, 0.72, 0.62, { at: [-0.55, 4.2, -0.02], bevel: 0.06 }),
    box(P.olive, 0.17, 0.72, 0.62, { at: [0.55, 4.2, -0.02], bevel: 0.06 }),
    tube(P.gun, [0.48, 4.2, 0.8], [0.55, 5.3, 0.95], 0.025),
  ];
  const pitch = [
    box(P.gun, 0.82, 0.5, 0.92, { at: [0, 0, -0.15], bevel: 0.14, seg: 2 }),
    box(P.oliveDark, 1.36, 0.86, 0.1, { at: [0, 0.08, -0.62], rot: [-0.2, 0, 0], bevel: 0.04 }),
    box(P.yellow, 1.16, 0.08, 0.11, { at: [0, 0.47, -0.71], rot: [-0.2, 0, 0], bevel: 0.02 }),
  ];
  const barrel = [];
  for (const x of [-0.19, 0.19]) {
    barrel.push(cyl(P.steel, 0.105, 0.82, { axis: 'z', at: [x, -0.04, -0.93], seg: 12 }),
      cyl(P.brass, 0.165, 0.24, { axis: 'z', at: [x, -0.04, -1.38], seg: 14, bevel: 0.04 }),
      cyl(P.pilot, 0.1, 0.05, { axis: 'z', at: [x, -0.04, -1.515], seg: 12 }));
  }
  barrel.push(box(P.gun, 0.5, 0.1, 0.1, { at: [0, -0.04, -1.08], bevel: 0.03 }));
  return { base: merge(base), yaw: merge(yaw), pitch: merge(pitch), barrel: merge(barrel) };
}

function mortarParts() {
  const base = [box(P.bagDark, 3.1, 1.05, 3.1, { at: [0, 0.52, 0], bevel: 0.2, seg: 2 })];
  // The ring over the floor: four banks and three staggered courses of bags on each.
  for (const s of [-1, 1]) {
    base.push(box(P.bagDark, 3.04, 1.0, 0.98, { at: [0, 1.48, s * 1.02], bevel: 0.2, seg: 2 }),
      box(P.bagDark, 0.98, 1.0, 1.2, { at: [s * 1.02, 1.48, 0], bevel: 0.2, seg: 2 }));
  }
  for (let row = 0; row < 6; row++) {
    const y = 0.3 + row * 0.335, shift = row & 1 ? 0.37 : 0;
    for (let side = 0; side < 4; side++) {
      for (let k = 0; k < 4; k++) {
        const along = Math.max(-1.3, Math.min(1.3, -1.3 + k * 0.76 + shift)), out = 1.57;
        const at = side < 2 ? [along, y, side ? out : -out] : [side === 2 ? out : -out, y, along];
        base.push(capsule((row + k) % 3 ? P.bag : P.bagDark, 0.185, 0.36, { axis: side < 2 ? 'x' : 'z', at, seg: 8 }));
      }
    }
  }
  for (const [x, z] of [[-1.05, 0.95], [-0.75, 1.05], [-0.95, 0.68]]) {
    base.push(cyl(P.olive, 0.11, 0.55, { at: [x, 2.26, z], seg: 10, bevel: 0.04 }), cyl(P.brass, 0.115, 0.09, { at: [x, 2.42, z], seg: 10 }));
  }
  const yaw = [
    cyl(P.gun, 0.49, 0.2, { at: [0, 1.1, 0], seg: 22, bevel: 0.05 }),
    tube(P.steel, [-0.47, 1.1, -0.47], [-0.12, 2.3, -0.5], 0.06),
    tube(P.steel, [0.47, 1.1, -0.47], [0.12, 2.3, -0.5], 0.06),
    torus(P.yellow, 0.49, 0.035, { at: [0, 1.2, 0], seg: 26 }),
  ];
  const pitch = [
    cyl(P.oliveDark, 0.33, 0.5, { axis: 'z', at: [0, 0, -0.22], seg: 16, bevel: 0.08 }),
    box(P.gun, 0.2, 0.2, 0.3, { at: [0.36, 0, -0.9], bevel: 0.05 }),
    cyl(P.lens, 0.07, 0.05, { axis: 'z', at: [0.36, 0, -1.07] }),
  ];
  const barrel = [
    cyl(P.olive, 0.235, 2.15, { axis: 'z', at: [0, 0, -1.08], seg: 16 }),
    cyl(P.steel, 0.285, 0.22, { axis: 'z', at: [0, 0, -2.08], seg: 16, bevel: 0.04 }),
    cyl(P.steel, 0.275, 0.2, { axis: 'z', at: [0, 0, -1.2], seg: 16, bevel: 0.04 }),
    cyl(P.yellow, 0.25, 0.1, { axis: 'z', at: [0, 0, -1.7], seg: 16 }),
  ];
  return { base: merge(base), yaw: merge(yaw), pitch: merge(pitch), barrel: merge(barrel) };
}

function railgunParts() {
  const base = [
    box(P.steel, 3.14, 2.06, 3.14, { at: [0, 1.03, 0], bevel: 0.19, seg: 2 }),
    box(P.concreteDark, 3.7, 0.26, 3.7, { at: [0, 0.12, 0], bevel: 0.1 }),
    cyl(P.gun, 1.46, 0.2, { at: [0, 2.15, 0], seg: 30, bevel: 0.05 }),
    torus(P.volt, 1.5, 0.04, { at: [0, 2.24, 0], seg: 36 }),
  ];
  for (const s of [-1, 1]) {
    base.push(box(P.yellow, 2.8, 0.14, 0.07, { at: [0, 1.82, s * 1.59], bevel: 0.025 }));
    base.push(box(P.yellow, 0.07, 0.14, 2.8, { at: [s * 1.59, 1.82, 0], bevel: 0.025 }));
    // Capacitor banks on the flanks, cabled into the turntable.
    for (const z of [-0.85, 0, 0.85]) {
      base.push(cyl(P.ceramic, 0.3, 1.5, { at: [s * 1.82, 1.0, z], seg: 14, bevel: 0.08 }),
        torus(P.volt, 0.31, 0.035, { at: [s * 1.82, 0.75, z], seg: 18 }),
        torus(P.volt, 0.31, 0.035, { at: [s * 1.82, 1.25, z], seg: 18 }),
        cyl(P.brass, 0.33, 0.12, { at: [s * 1.82, 1.8, z], seg: 14, bevel: 0.03 }),
        tube(P.copper, [s * 1.82, 1.86, z], [s * 1.25, 2.28, z * 0.8], 0.06));
    }
  }
  const yaw = [
    cyl(P.oliveDark, 1.18, 0.34, { at: [0, 2.4, 0], seg: 26, bevel: 0.07 }),
    box(P.olive, 1.75, 1.05, 2.3, { at: [0, 3.02, 0.85], bevel: 0.28, seg: 2 }),
    box(P.olive, 0.26, 1.35, 1.2, { at: [-0.72, 3.35, -0.05], bevel: 0.09 }),
    box(P.olive, 0.26, 1.35, 1.2, { at: [0.72, 3.35, -0.05], bevel: 0.09 }),
    cyl(P.steel, 0.3, 1.9, { axis: 'x', at: [0, 3.7, 0], seg: 16 }),
    cyl(P.copper, 0.46, 1.95, { axis: 'x', at: [0, 3.55, 1.75], seg: 20, bevel: 0.1 }),
    torus(P.volt, 0.47, 0.04, { axis: 'x', at: [-0.55, 3.55, 1.75], seg: 24 }),
    torus(P.volt, 0.47, 0.04, { axis: 'x', at: [0.55, 3.55, 1.75], seg: 24 }),
    tube(P.gun, [0.6, 3.5, 1.3], [0.66, 5.3, 1.45], 0.028),
    box(P.gun, 0.34, 0.34, 0.6, { at: [-1.04, 3.95, -0.2], bevel: 0.08 }),
    cyl(P.lens, 0.11, 0.06, { axis: 'z', at: [-1.04, 3.95, -0.53] }),
  ];
  const pitch = [
    box(P.oliveDark, 0.95, 0.82, 1.5, { at: [0, 0, -0.25], bevel: 0.19, seg: 2 }),
    box(P.yellow, 0.99, 0.08, 0.12, { at: [0, 0.38, -0.85], bevel: 0.02 }),
    box(P.gun, 0.28, 0.24, 0.7, { at: [0, 0.54, -0.2], bevel: 0.06 }),
    cyl(P.lens, 0.09, 0.05, { axis: 'z', at: [0, 0.54, -0.57] }),
  ];
  const barrel = [
    box(P.volt, 0.07, 0.07, 3.35, { at: [0, 0, -2.6], bevel: 0.015 }),
  ];
  for (const y of [-0.21, 0.21]) {
    barrel.push(box(P.gun, 0.24, 0.13, 3.55, { at: [0, y, -2.55], bevel: 0.04 }),
      box(P.steel, 0.32, 0.06, 3.3, { at: [0, y * 1.42, -2.5], bevel: 0.02 }));
  }
  for (let i = 0; i < 4; i++) {
    const z = -1.35 - i * 0.82;
    barrel.push(box(P.oliveDark, 0.62, 0.86, 0.22, { at: [0, 0, z], bevel: 0.07 }),
      torus(P.copper, 0.5, 0.085, { axis: 'z', at: [0, 0, z - 0.2], seg: 22 }),
      torus(P.volt, 0.5, 0.03, { axis: 'z', at: [0, 0, z - 0.33], seg: 22 }));
  }
  barrel.push(box(P.steel, 0.46, 0.66, 0.2, { at: [0, 0, -4.2], bevel: 0.06 }));
  return { base: merge(base), yaw: merge(yaw), pitch: merge(pitch), barrel: merge(barrel) };
}

/**
 * Lightning: jagged camera-facing ribbons in one dynamic mesh, a soft wide layer under a thin
 * white one. A bolt re-jitters every few frames until its life is over.
 */
export function createBolts(ctx, parent) {
  const CAPACITY = 2400;
  // `rgb`, not `color`: the vertex colour attribute below is stored under that name and would shadow the tint
  // (its [0] is undefined, every vertex colour NaN, and the NaN smears through the bloom chain as black).
  const layers = [{ rgb: [0.22, 0.6, 1], width: 0.34 }, { rgb: [0.85, 0.97, 1], width: 0.075 }].map(spec => {
    const geometry = new THREE.BufferGeometry();
    const position = new THREE.BufferAttribute(new Float32Array(CAPACITY * 18), 3).setUsage(THREE.DynamicDrawUsage);
    const color = new THREE.BufferAttribute(new Float32Array(CAPACITY * 18), 3).setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute('position', position);
    geometry.setAttribute('color', color);
    geometry.setDrawRange(0, 0);
    const material = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, ...GLOW,
      depthWrite: false, side: THREE.DoubleSide, toneMapped: false, fog: false });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.frustumCulled = false;
    mesh.renderOrder = 6;
    mesh.userData.noShadow = true;
    mesh.visible = false;
    parent.add(mesh);
    return { ...spec, geometry, material, mesh, position, color };
  });
  const bolts = [];

  function path(from, to, spread) {
    let points = [from, to];
    const length = Math.hypot(to[0] - from[0], to[1] - from[1], to[2] - from[2]);
    let amp = Math.min(1.1, length * spread);
    const depth = length > 6 ? 4 : 3;
    for (let pass = 0; pass < depth; pass++) {
      const next = [points[0]];
      for (let i = 1; i < points.length; i++) {
        const a = points[i - 1], b = points[i];
        next.push([(a[0] + b[0]) / 2 + (Math.random() * 2 - 1) * amp, (a[1] + b[1]) / 2 + (Math.random() * 2 - 1) * amp, (a[2] + b[2]) / 2 + (Math.random() * 2 - 1) * amp], b);
      }
      points = next;
      amp *= 0.52;
    }
    return points;
  }

  function shape(bolt) {
    bolt.lines = [];
    const main = path(bolt.from, bolt.to, 0.13);
    bolt.lines.push({ points: main, width: bolt.width });
    for (let f = 0; f < bolt.forks; f++) {
      const p = main[1 + Math.floor(Math.random() * (main.length - 2))];
      const end = [p[0] + (Math.random() * 2 - 1) * 2, p[1] + (Math.random() * 2 - 1.3) * 1.8, p[2] + (Math.random() * 2 - 1) * 2];
      bolt.lines.push({ points: path(p, end, 0.18), width: bolt.width * 0.5 });
    }
    bolt.jitterAt = bolt.age + 0.055;
  }

  return {
    add(from, to, { life = 0.42, delay = 0, width = 1, forks = 2 } = {}) {
      if (bolts.length > 96) bolts.shift();
      const bolt = { from, to, life, width, forks, age: -delay, lines: null, jitterAt: 0 };
      shape(bolt);
      bolts.push(bolt);
    },
    update(dt) {
      for (let i = bolts.length - 1; i >= 0; i--) {
        const b = bolts[i];
        b.age += dt;
        if (b.age >= b.life) bolts.splice(i, 1);
        else if (b.age >= b.jitterAt) shape(b);
      }
      const cam = ctx.camera?.position;
      for (const layer of layers) {
        const pos = layer.position.array, col = layer.color.array;
        let q = 0;
        if (cam) for (const b of bolts) {
          if (b.age < 0) continue;
          const fade = (1 - b.age / b.life) ** 1.4 * (0.75 + 0.25 * Math.random());
          const r = layer.rgb[0] * fade, g = layer.rgb[1] * fade, bl = layer.rgb[2] * fade;
          for (const line of b.lines) {
            const pts = line.points;
            for (let i = 1; i < pts.length && q < CAPACITY; i++, q++) {
              const a = pts[i - 1], c = pts[i];
              const dx = c[0] - a[0], dy = c[1] - a[1], dz = c[2] - a[2];
              const vx = cam.x - a[0], vy = cam.y - a[1], vz = cam.z - a[2];
              let sx = dy * vz - dz * vy, sy = dz * vx - dx * vz, sz = dx * vy - dy * vx;
              // Far bolts keep a minimum width on screen.
              const w = Math.max(layer.width * line.width, Math.hypot(vx, vy, vz) * layer.width * 0.0045) / (Math.hypot(sx, sy, sz) || 1);
              sx *= w; sy *= w; sz *= w;
              const o = q * 18;
              pos[o] = a[0] - sx; pos[o + 1] = a[1] - sy; pos[o + 2] = a[2] - sz;
              pos[o + 3] = a[0] + sx; pos[o + 4] = a[1] + sy; pos[o + 5] = a[2] + sz;
              pos[o + 6] = c[0] + sx; pos[o + 7] = c[1] + sy; pos[o + 8] = c[2] + sz;
              pos[o + 9] = a[0] - sx; pos[o + 10] = a[1] - sy; pos[o + 11] = a[2] - sz;
              pos[o + 12] = c[0] + sx; pos[o + 13] = c[1] + sy; pos[o + 14] = c[2] + sz;
              pos[o + 15] = c[0] - sx; pos[o + 16] = c[1] - sy; pos[o + 17] = c[2] - sz;
              for (let k = 0; k < 6; k++) { col[o + k * 3] = r; col[o + k * 3 + 1] = g; col[o + k * 3 + 2] = bl; }
            }
          }
        }
        layer.geometry.setDrawRange(0, q * 6);
        layer.mesh.visible = q > 0;
        if (q > 0) {
          layer.position.clearUpdateRanges?.(); layer.position.addUpdateRange?.(0, q * 18);
          layer.color.clearUpdateRanges?.(); layer.color.addUpdateRange?.(0, q * 18);
          layer.position.needsUpdate = true; layer.color.needsUpdate = true;
        }
      }
    },
    dispose() {
      bolts.length = 0;
      for (const layer of layers) { parent.remove(layer.mesh); layer.geometry.dispose(); layer.material.dispose(); }
    },
  };
}

/** The flame cone: apex at the origin, one metre long toward -Z, animated in the shader. */
function createJetMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: { time: { value: 0 }, power: { value: 0 } },
    vertexShader: `
uniform float time;
varying vec3 vJet;
void main() {
  vec3 p = position;
  float v = -p.z;
  p.x += sin( v * 9.0 - time * 17.0 + p.y * 3.0 ) * 0.035 * v;
  p.y += ( cos( v * 7.0 - time * 13.0 + p.x * 4.0 ) * 0.04 + 0.05 * v ) * v;
  vJet = position;
  gl_Position = projectionMatrix * modelViewMatrix * vec4( p, 1.0 );
}`,
    fragmentShader: `
uniform float time;
uniform float power;
varying vec3 vJet;
void main() {
  float v = clamp( -vJet.z, 0.0, 1.0 );
  float a = atan( vJet.y, vJet.x );
  float n = 0.5 + 0.5 * sin( a * 5.0 + v * 14.0 - time * 19.0 );
  float m = 0.5 + 0.5 * sin( a * 3.0 - v * 23.0 + time * 11.0 );
  vec3 col = mix( vec3( 1.0, 0.92, 0.6 ), vec3( 1.0, 0.45, 0.06 ), smoothstep( 0.05, 0.45, v ) );
  col = mix( col, vec3( 0.75, 0.1, 0.02 ), smoothstep( 0.55, 1.0, v ) );
  float alpha = power * ( 1.0 - smoothstep( 0.55, 1.0, v ) ) * smoothstep( 0.0, 0.05, v ) * ( 0.12 + 0.34 * n * m );
  gl_FragColor = vec4( col, alpha );
}`,
    transparent: true, depthWrite: false, ...GLOW, side: THREE.DoubleSide,
  });
}

/** Drawn as a batch (defence-batch.js), `defStates` holds the other three for every part. */
export function createMaterial() {
  // defCut: world height up to which the cladding is on (assembly.js), glow of the seam.
  const uniforms = { defDamage: { value: 0 }, defFlash: { value: 0 }, defCut: { value: new THREE.Vector2(1e6, 0) }, defStates: { value: null } };
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7, metalness: 0.2 });
  material.name = 'invasion-defence';
  patchCharacterMaterial(material);
  const base = material.onBeforeCompile;
  material.onBeforeCompile = function (shader, renderer) {
    base?.call(this, shader, renderer);
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
attribute vec4 surf;
varying vec4 vDefSurf;
varying vec3 vDefLocal;
varying float vDefY;
flat varying vec4 vDefState;
#ifdef USE_BATCHING
  uniform highp sampler2D defStates;
#else
  uniform float defDamage;
  uniform float defFlash;
  uniform vec2 defCut;
#endif`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
  vDefSurf = surf; vDefLocal = position;
  #ifdef USE_BATCHING
    int defId = int( getIndirectIndex( gl_DrawID ) );
    vDefState = texelFetch( defStates, ivec2( defId % ${STATE_WIDTH}, defId / ${STATE_WIDTH} ), 0 );
    vDefY = ( modelMatrix * batchingMatrix * vec4( position, 1.0 ) ).y;
  #else
    vDefState = vec4( defDamage, defFlash, defCut );
    vDefY = ( modelMatrix * vec4( position, 1.0 ) ).y;
  #endif`)
      // The character light knows instances, not batches.
      .replace('voxelWorld = modelMatrix * voxelWorld;', `#ifdef USE_BATCHING
    voxelWorld = batchingMatrix * voxelWorld;
    voxelNormal = mat3( batchingMatrix ) * voxelNormal;
  #endif
  voxelWorld = modelMatrix * voxelWorld;`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec4 vDefSurf;
varying vec3 vDefLocal;
varying float vDefY;
flat varying vec4 vDefState;
float defHash( vec3 p ) {
  p = fract( p * 0.3183099 + vec3( 0.71, 0.113, 0.419 ) );
  p *= 17.0;
  return fract( p.x * p.y * p.z * ( p.x + p.y + p.z ) );
}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
  // Under construction: plates go on one by one behind a glowing seam.
  float defDamage = vDefState.x, defFlash = vDefState.y, defSeam = 0.0;
  vec2 defCut = vDefState.zw;
  if ( defCut.y > 0.0 ) {
    float rise = defCut.x - vDefY - ( defHash( floor( vDefLocal * vec3( 2.3, 1.7, 2.3 ) ) ) - 0.5 ) * 0.55;
    if ( rise < 0.0 ) discard;
    defSeam = 1.0 - smoothstep( 0.0, 0.3, rise );
  }
  {
    float soot = defHash( floor( vDefLocal * 3.2 ) ) * 0.6 + defHash( floor( vDefLocal * 9.0 ) ) * 0.4;
    float burnt = smoothstep( 1.0 - defDamage * 1.15, 1.08 - defDamage * 0.95, soot );
    diffuseColor.rgb = mix( diffuseColor.rgb * ( 1.0 - 0.3 * defDamage ), vec3( 0.028, 0.024, 0.02 ), burnt * 0.92 );
  }`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = vDefSurf.x;')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = vDefSurf.y;')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
  totalEmissiveRadiance += diffuseColor.rgb * vDefSurf.z + vec3( 1.0, 0.5, 0.2 ) * defFlash * 0.5
    + mix( vec3( 1.0, 0.24, 0.03 ), vec3( 1.0, 0.8, 0.45 ), defSeam ) * defSeam * defSeam * 2.4;`);
  };
  material.customProgramCacheKey = () => 'invasion-defence-v3';
  return { material, uniforms };
}

/**
 * Cantilevered armored turret platform + steel corbel struts anchored directly into the actual supporting
 * wall cells underneath (`mask` bit `ix + iz * span` = wall top present at bottom grid cell `(ix, iz)`).
 * Built in world-axis space (`rotation.y = 0`) so 2x2 cantilevered, 3x3 centered, and L-corner mounts
 * always bolt flush into solid wall masonry with zero floating brackets.
 */
export function wallMountParts(span, mask) {
  const deck = span + 0.34, half = deck / 2;
  const parts = [
    box(P.steel, deck, 0.24, deck, { at: [0, -0.06, 0], bevel: 0.06 }),
    box(P.gun, deck + 0.06, 0.08, deck + 0.06, { at: [0, -0.18, 0], bevel: 0.02 }),
  ];
  for (const s of [-1, 1]) {
    parts.push(
      box(P.yellow, deck - 0.14, 0.07, 0.06, { at: [0, -0.04, s * (half + 0.015)], bevel: 0.015 }),
      box(P.yellow, 0.06, 0.07, deck - 0.14, { at: [s * (half + 0.015), -0.04, 0], bevel: 0.015 }),
    );
  }
  // Collect local (cx, cz) centers of the supporting wall cells below this turret's footprint.
  const sups = [];
  for (let iz = 0; iz < span; iz++) for (let ix = 0; ix < span; ix++) {
    if ((mask >> (ix + iz * span)) & 1) sups.push([ix + 0.5 - span / 2, iz + 0.5 - span / 2]);
  }
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  // Anchor every corner bolt & diagonal corbel strut into the nearest supporting wall cell's solid upper parapet.
  const dropY = -0.82;
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const ux = sx * (half - 0.18), uz = sz * (half - 0.18);
    parts.push(cyl(P.gun, 0.11, 0.14, { at: [ux, 0.1, uz], seg: 10 }));
    if (!sups.length) continue;
    let best = sups[0], bestD = Infinity;
    for (const s of sups) {
      const d = Math.hypot(ux - s[0], uz - s[1]);
      if (d < bestD) { bestD = d; best = s; }
    }
    const ax = clamp(ux, best[0] - 0.36, best[0] + 0.36);
    const az = clamp(uz, best[1] - 0.36, best[1] + 0.36);
    parts.push(tube(P.steel, [ux, -0.16, uz], [ax, dropY, az], 0.095));
    // Bolted steel wall flange plate seated flush on whichever wall face the strut enters.
    const outX = ux > best[0] + 0.5 ? 1 : ux < best[0] - 0.5 ? -1 : 0;
    const outZ = uz > best[1] + 0.5 ? 1 : uz < best[1] - 0.5 ? -1 : 0;
    if (outX) parts.push(box(P.gun, 0.12, 0.34, 0.34, { at: [best[0] + outX * 0.5, dropY, az], bevel: 0.025 }));
    else if (outZ) parts.push(box(P.gun, 0.34, 0.34, 0.12, { at: [ax, dropY, best[1] + outZ * 0.5], bevel: 0.025 }));
    else parts.push(box(P.gun, 0.24, 0.28, 0.24, { at: [ax, dropY, az], bevel: 0.03 }));
  }
  return merge(parts);
}

const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));
const BUILDERS = { mgturret: mgParts, atturret: atParts, ammo: crateParts, mines: mineParts, tesla: teslaParts, flame: flameParts, mortar: mortarParts, railgun: railgunParts };

export function create(ctx) {
  const group = new THREE.Group();
  group.name = 'invasion-defences';
  // Towers and blown-off heads. The scene's walk stops here: update() has their matrices ready for the batch.
  const moved = new THREE.Group();
  moved.updateMatrixWorld = () => {};
  group.add(moved);
  ctx.root?.add(group);
  ctx.app?.worldview?.dynamicShadows?.addCasterRoot(group);
  const geometries = new Map();
  const mountGeometries = new Map();
  const partsOf = kind => {
    let parts = geometries.get(kind);
    if (!parts) geometries.set(kind, parts = BUILDERS[kind]());
    return parts;
  };
  const mountGeoFor = (kind, mask) => {
    const span = BUILD_CATALOG[kind]?.size[0] ?? 2;
    const key = `${span}:${mask}`;
    let geo = mountGeometries.get(key);
    if (!geo) mountGeometries.set(key, geo = wallMountParts(span, mask));
    return geo;
  };
  const views = new Map();
  const wrecks = [];
  const shells = [];
  const lobs = [];
  let lobSerial = 0;
  const burning = new Map();
  let rows = null, time = 0, primed = false;
  const bolts = createBolts(ctx, group);
  const assembly = createAssembly(ctx, group, bolts);
  const jetGeometry = new THREE.ConeGeometry(1, 1, 24, 10, true).translate(0, -0.5, 0).rotateX(Math.PI / 2);
  const orbGeometry = new THREE.SphereGeometry(1, 20, 12);
  const lobGeometry = new THREE.SphereGeometry(1, 10, 6);
  const lobMaterial = new THREE.MeshBasicMaterial({ color: 0xffb45a, transparent: true, opacity: 0.95, ...GLOW, depthWrite: false, toneMapped: false });
  const shellGeometry = new THREE.SphereGeometry(1, 10, 6);
  const shellMaterial = new THREE.MeshBasicMaterial({ color: 0xffc46a, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false });
  const ringGeometry = new THREE.RingGeometry(0.82, 1, 48).rotateX(-Math.PI / 2);
  const beams = [], spentBeams = [];
  // One metre of beam along +Z, scaled to its length.
  const beamGeometry = new THREE.CylinderGeometry(1, 1, 1, 12, 1, true).rotateX(Math.PI / 2).translate(0, 0, 0.5);
  const chargeRingGeometry = new THREE.TorusGeometry(0.6, 0.045, 6, 28);
  // The layers stay dim: where their sum runs far past white the post chain draws it black.
  const beamLayers = [{ color: 0xcdeeff, width: 0.07, opacity: 0.5 }, { color: 0x3aa8ff, width: 0.22, opacity: 0.28 }, { color: 0x1f5dff, width: 0.6, opacity: 0.1 }];

  const near = (x, y, z) => {
    const c = ctx.camera?.position;
    return !c || (c.x - x) ** 2 + (c.y - y) ** 2 + (c.z - z) ** 2 < EFFECT_RANGE ** 2;
  };

  const shared = createMaterial(), batch = createDefenceBatch(group, shared);
  const led = batch.lamp;

  function createView(id, kind, x, y, z, facing, mountMask = 0) {
    const cells = buildFootprint(kind, { x, y, z }, facing);
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (const [cx, , cz] of cells) { x0 = Math.min(x0, cx); x1 = Math.max(x1, cx + 1); z0 = Math.min(z0, cz); z1 = Math.max(z1, cz + 1); }
    const root = new THREE.Group();
    root.name = `invasion-${kind}-${id}`;
    root.position.set((x0 + x1) / 2, y, (z0 + z1) / 2);
    const parts = partsOf(kind), nodes = [];
    const uniforms = { defDamage: { value: 0 }, defFlash: { value: 0 }, defCut: { value: new THREE.Vector2(1e6, 0) } };
    const mesh = (geometry, parent) => {
      const node = batch.part(geometry, parent, uniforms);
      nodes.push(node);
      return node;
    };
    const facingYaw = FACING_YAW[facing] ?? 0;
    const view = { id, kind, root, uniforms, nodes, hp: 1, maxHp: 1, stage: 0, gone: 0, age: primed ? 0 : 10, onWall: mountMask > 0, mountMask, mountNode: null,
      seed: (x * 13 + z * 7) % 17, smokeAt: 0, sparkAt: 0, flash: 0, facingYaw,
      yaw: facingYaw, pitch: 0, target: 0, recoil: 0, lastShot: -10, leds: [], mines: null, ring: null, used: -10, slot: 0, extras: [], boot: 0 };
    if (mountMask > 0 && isWallMountable(kind)) {
      view.mountNode = mesh(mountGeoFor(kind, mountMask), root);
    }
    if (TURRETS[kind]) {
      const spec = TURRETS[kind];
      const base = view.base = mesh(parts.base, root);
      base.rotation.y = facingYaw;
      view.head = new THREE.Group();
      view.head.rotation.y = facingYaw;
      mesh(parts.yaw, view.head);
      view.gun = new THREE.Group();
      view.gun.position.y = spec.pivotY;
      mesh(parts.pitch, view.gun);
      view.barrel = mesh(parts.barrel, view.gun);
      view.head.add(view.gun);
      root.add(view.head);
      view.leds.push(kind === 'atturret' ? led(view.head, 0.5, 3.94, 0.55, 0.11)
        : kind === 'railgun' ? led(view.head, 0.66, 5.34, 1.45, 0.1)
        : kind === 'flame' ? led(view.head, 0.55, 5.34, 0.95, 0.08)
          // On the muzzle: anything lower is hidden behind the pit's sandbags.
          : kind === 'mortar' ? led(view.barrel, 0, 0.35, -2.08, 0.1) : led(view.gun, 0.2, 0.27, 0.2, 0.065));
      if (kind === 'flame') {
        view.firing = false; view.firingAt = -10; view.power = 0; view.puffAt = 0;
        view.jet = new THREE.Group();
        view.jet.position.z = -1.45;
        view.jetMaterial = createJetMaterial();
        // Three nested cones: a hot core inside two wider sheets.
        view.reach = FLAME_REACH;
        for (const [length, width] of JET_CONES) {
          const cone = new THREE.Mesh(jetGeometry, view.jetMaterial);
          cone.scale.set(FLAME_REACH * length * width, FLAME_REACH * length * width, FLAME_REACH * length);
          cone.frustumCulled = false;
          cone.userData.noShadow = true;
          view.jet.add(cone);
        }
        view.jet.visible = false;
        view.gun.add(view.jet);
      } else if (kind === 'mortar') view.pitch = MORTAR_PITCH;
      else if (kind === 'railgun') {
        view.chargeAt = -10; view.chargeFor = 0;
        // Rings of light that run down the rails while the gun charges.
        view.rings = [0, 1, 2].map(() => {
          const ring = new THREE.Mesh(chargeRingGeometry, new THREE.MeshBasicMaterial({ color: 0x3aa8ff, transparent: true, opacity: 0.4, ...GLOW, depthWrite: false, toneMapped: false }));
          ring.userData.noShadow = true;
          ring.visible = false;
          view.gun.add(ring);
          return ring;
        });
        view.orb = new THREE.Mesh(orbGeometry, new THREE.MeshBasicMaterial({ color: 0xbfeaff, transparent: true, opacity: 0.55, ...GLOW, depthWrite: false, toneMapped: false }));
        view.halo = new THREE.Mesh(orbGeometry, new THREE.MeshBasicMaterial({ color: 0x3aa8ff, transparent: true, opacity: 0.25, ...GLOW, depthWrite: false, toneMapped: false }));
        for (const m of [view.orb, view.halo]) { m.position.z = -RAIL_MUZZLE - 0.1; m.userData.noShadow = true; m.visible = false; view.gun.add(m); }
      }
    } else if (kind === 'tesla') {
      const base = view.base = mesh(parts.base, root);
      base.rotation.y = facingYaw;
      view.zapAt = -10; view.crackleAt = 0;
      view.orb = new THREE.Mesh(orbGeometry, new THREE.MeshBasicMaterial({ color: 0xbff4ff, toneMapped: false }));
      view.halo = new THREE.Mesh(orbGeometry, new THREE.MeshBasicMaterial({ color: 0x3aa8ff, transparent: true, opacity: 0.2, ...GLOW, depthWrite: false, toneMapped: false }));
      for (const m of [view.orb, view.halo]) { m.position.y = 6.3; m.userData.noShadow = true; root.add(m); }
      view.leds.push(led(root, 0, 2.24, 1.12, 0.07));
    } else if (kind === 'ammo') {
      const base = mesh(parts.base, root);
      base.rotation.y = facingYaw;
      view.leds.push(led(base, 0.92, 2.14, 0.4, 0.07));
      view.ring = new THREE.Mesh(ringGeometry, new THREE.MeshBasicMaterial({ color: 0x6dff9a, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
      view.ring.position.y = 0.06;
      view.ring.userData.noShadow = true;
      root.add(view.ring);
    } else {
      view.mines = MINE_LAYOUT.map(([dx, dz]) => {
        const node = new THREE.Group();
        node.position.set(dx, 0, dz);
        mesh(parts.base, node);
        const light = led(node, 0, 0.21, 0, 0.055);
        root.add(node);
        view.leds.push(light);
        return { node, alive: true };
      });
    }
    moved.add(root);
    views.set(id, view);
    return view;
  }

  /** Hang field module `slot` on the tower; `show`: the drones bring it. */
  function setModule(view, slot, show) {
    if (view.slot === slot) return;
    view.slot = slot;
    for (const node of view.extras) batch.release(node);
    const frames = { base: view.base, yaw: view.head, pitch: view.gun, barrel: view.barrel }, parts = modGeometry(view.kind, slot);
    view.extras = Object.entries(parts ?? {}).map(([frame, geometry]) => batch.part(geometry, frames[frame], view.uniforms));
    const spec = towerMod(view.kind, slot)?.spec;
    if (view.kind === 'flame') {
      view.reach = spec?.range ?? FLAME_REACH;
      const wide = (spec?.halfAngle ?? FLAME_HALF) / FLAME_HALF;
      view.jet.children.forEach((cone, i) => {
        const [length, width] = JET_CONES[i];
        cone.scale.set(view.reach * length * width * wide, view.reach * length * width * wide, view.reach * length);
      });
    }
    if (show && slot) assembly.fit(view, view.extras);
  }

  function removeView(view) {
    assembly.drop(view);
    views.delete(view.id);
    view.root.removeFromParent();
    for (const node of [...view.nodes, ...view.extras, ...view.leds]) batch.release(node);
    view.ring?.material.dispose();
    view.jetMaterial?.dispose();
    view.orb?.material.dispose();
    view.halo?.material.dispose();
    for (const ring of view.rings ?? []) ring.material.dispose();
  }

  function destroyView(view) {
    if (assembly.busy(view)) assembly.finish(view);
    assembly.drop(view);
    const p = view.root.position, spec = view.kind === 'tesla' ? TESLA : TURRETS[view.kind];
    if (view.jet) view.jet.visible = false;
    if (view.kind === 'tesla' && near(p.x, p.y, p.z)) {
      for (let i = 0; i < 7; i++) {
        const a = i * 0.9;
        bolts.add([p.x, p.y + 6.2, p.z], [p.x + Math.cos(a) * 5, p.y + 0.3 + Math.random() * 3, p.z + Math.sin(a) * 5], { life: 0.55, delay: i * 0.04 });
      }
    }
    if (near(p.x, p.y, p.z)) {
      const fx = ctx.fx;
      if (spec) fx?.explosion(p.x, p.y + 2.6, p.z, spec.blast, 'shell');
      fx?.shards(p.x, p.y + (spec ? 2.4 : 0.6), p.z, spec ? 22 : 10, 0.13);
      fx?.emit('smoke', [p.x, p.y + 1.6, p.z], { count: spec ? 14 : 5, scale: spec ? 1.6 : 0.8 });
      fx?.emit('ember', [p.x, p.y + 1.6, p.z], { count: spec ? 12 : 4, scale: 1 });
    }
    if (view.head) {
      // The head is blown off its mount and tumbles before it disappears.
      const head = view.head;
      head.position.copy(p);
      moved.add(head);
      if (view.kind === 'railgun') for (const m of [view.orb, view.halo, ...view.rings]) { m.visible = false; m.material.dispose(); }
      // The base and wall-mount platform go with the tower, what hangs on the head flies with it.
      for (const node of [...view.leds, view.base, ...(view.mountNode ? [view.mountNode] : []), ...view.extras.filter(n => n.parent === view.base)]) batch.release(node);
      const floor = ctx.groundAt ? ctx.groundAt(p.x, p.y, p.z) : p.y - 2.4;
      wrecks.push({ head, nodes: [...view.nodes, ...view.extras].filter(n => n.parent), age: 0, vx: Math.sin(view.seed) * 2.5, vy: 6.5, vz: Math.cos(view.seed) * 2.5, floor });
      views.delete(view.id);
      view.root.removeFromParent();
      view.jetMaterial?.dispose();
      return;
    }
    removeView(view);
  }

  function syncRows(list) {
    const wallTops = new Set();
    for (const row of list) {
      if (!isWallMountSupport(row[1]) || row[9] >= 3) continue;
      const topLevel = BUILD_CATALOG[row[1]].size[1] - 1;
      for (const c of buildShape(row[1], { x: row[3], y: row[4], z: row[5] }, row[6])) {
        if (c.b === 0 && c.level === topLevel) wallTops.add(`${c.x},${c.y},${c.z}`);
      }
    }
    const wallMaskFor = (kind, x, y, z, facing) => {
      if (!isWallMountable(kind) || !wallTops.size) return 0;
      const shape = buildShape(kind, { x, y, z }, facing);
      let x0 = Infinity, z0 = Infinity;
      for (const c of shape) if (c.level === 0) { x0 = Math.min(x0, c.x); z0 = Math.min(z0, c.z); }
      const span = BUILD_CATALOG[kind].size[0];
      let mask = 0;
      for (const c of shape) {
        if (c.level === 0 && wallTops.has(`${c.x},${c.y - 1},${c.z}`)) mask |= 1 << ((c.x - x0) + (c.z - z0) * span);
      }
      return mask;
    };
    const seen = new Set();
    for (const row of list) {
      const [id, kind, , x, y, z, facing, hp, maxHp, stage] = row;
      if (!BUILDERS[kind] || stage >= 3) continue;
      seen.add(id);
      let view = views.get(id);
      const until = row[10] || 0, slot = row[13] || 0;
      const mountMask = wallMaskFor(kind, x, y, z, facing);
      if (!view) {
        view = createView(id, kind, x, y, z, facing, mountMask);
        // Whoever joins later finds finished towers standing; one still under construction goes on going up.
        if (primed || until) {
          assembly.begin(view, { until, buildMs: BUILD_CATALOG[kind].buildMs });
          if (view.ring || view.mines) touchDown(view);
        }
        if (TOWER_MODS[kind]) setModule(view, slot, primed);
      } else {
        if (mountMask !== view.mountMask && isWallMountable(kind)) {
          if (view.mountNode) {
            batch.release(view.mountNode);
            const idx = view.nodes.indexOf(view.mountNode);
            if (idx >= 0) view.nodes.splice(idx, 1);
            view.mountNode = null;
          }
          view.mountMask = mountMask;
          view.onWall = mountMask > 0;
          if (mountMask > 0) {
            const mount = view.mountNode = batch.part(mountGeoFor(kind, mountMask), view.root, view.uniforms);
            view.nodes.push(mount);
          }
        }
        if (TOWER_MODS[kind]) setModule(view, slot, true);
      }
      if (hp < view.hp && view.maxHp === maxHp) view.flash = 1;
      view.hp = hp; view.maxHp = maxHp; view.stage = stage; view.gone = 0;
      if (view.mines && view.age > 1) {
        // Late joiners and missed events: the health says how many are left.
        let alive = view.mines.reduce((n, m) => n + m.alive, 0);
        const left = Math.ceil(hp / MINE_HP);
        for (let i = view.mines.length - 1; i >= 0 && alive > left && stage > 0; i--) {
          if (view.mines[i].alive) { view.mines[i].alive = false; view.mines[i].node.visible = false; alive--; }
        }
        for (const mine of view.mines) {
          if (alive >= left) break;
          if (!mine.alive) { mine.alive = true; mine.node.visible = true; alive++; }
        }
      }
    }
    for (const view of views.values()) if (!seen.has(view.id) && !view.gone) view.gone = time + 0.4;
    primed = true;
  }

  /** A crate or a mine field is set down: dust and a thud, nothing to weld. */
  function touchDown(view) {
    const p = view.root.position;
    if (!near(p.x, p.y, p.z)) return;
    ctx.fx?.emit('dust', [p.x, p.y + 0.2, p.z], { count: 12, scale: 1.1 });
    ctx.sound?.('foundation', [p.x, p.y + 0.4, p.z], { gain: 0.35, max: 45 });
  }

  function shot([, id, fx0, fy0, fz0, tx, ty, tz, hitN, flight]) {
    const view = views.get(id), fx = ctx.fx;
    // It fires already: no more building.
    if (view) assembly.finish(view);
    const from = [fx0, fy0, fz0], to = [tx, ty, tz];
    const heavy = view ? view.kind === 'atturret' : flight > 0;
    if (view?.head) {
      const dx = tx - fx0, dy = ty - fy0, dz = tz - fz0;
      view.yaw = Math.atan2(-dx, -dz);
      view.pitch = Math.atan2(dy, Math.hypot(dx, dz));
      view.recoil = 1;
      view.lastShot = time;
    }
    if (!fx || !near(fx0, fy0, fz0)) return;
    const sabot = heavy && view?.slot === 1;
    fx.tracer(from, to, sabot ? 'sabot' : heavy ? 'atturret' : 'mgturret');
    if (flight > 0) {
      const mesh = new THREE.Mesh(shellGeometry, shellMaterial);
      mesh.scale.set(0.16, 0.16, 1.1);
      mesh.position.set(fx0, fy0, fz0);
      mesh.lookAt(tx, ty, tz);
      mesh.userData.noShadow = true;
      group.add(mesh);
      shells.push({ mesh, from, to, age: 0, life: flight / 1000, puff: 0 });
      fx.emit('smoke', from, { count: 7, scale: 1.1 });
      fx.emit('fire', from, { count: 5, scale: 0.9 });
      fx.sparks(fx0, fy0, fz0, 10, { speed: 9, size: 1, life: 0.3 });
      fx.shakeAt(fx0, fy0, fz0, 2.2);
    } else {
      fx.sparks(tx, ty, tz, hitN ? 5 : 3, { speed: 5, size: 0.75, life: 0.26 });
      if (!hitN) fx.emit('dust', to, { count: 2, scale: 0.5 });
    }
    if (hitN) ctx.units?.hit?.(unitIdFor(hitN));
  }

  function railCharge([, id, ms]) {
    const view = views.get(id);
    if (view?.kind !== 'railgun') return;
    assembly.finish(view);
    view.chargeAt = time; view.chargeFor = ms / 1000;
  }

  function railBeam([, x0, y0, z0, x1, y1, z1, source]) {
    const view = source ? views.get(source) : null;
    const dx = x1 - x0, dy = y1 - y0, dz = z1 - z0, length = Math.hypot(dx, dy, dz);
    if (!(length > 0.1)) return;
    if (view?.kind === 'railgun') {
      view.yaw = Math.atan2(-dx, -dz);
      view.pitch = Math.atan2(dy, Math.hypot(dx, dz));
      view.recoil = 1;
      view.lastShot = time;
      view.chargeFor = 0;
    }
    const { root, layers } = spentBeams.pop() ?? createBeam();
    root.position.set(x0, y0, z0);
    root.lookAt(x1, y1, z1);
    group.add(root);
    if (beams.length > 12) dropBeam(0);
    beams.push({ root, layers, length, age: 0 });
    const fx = ctx.fx;
    if (!fx) return;
    fx.sparks(x1, y1, z1, 26, { color: 0x9fe4ff, speed: 14, size: 1.4, life: 0.6 });
    fx.emit('fire', [x1, y1, z1], { count: 12, scale: 1.6 });
    fx.emit('smoke', [x1, y1, z1], { count: 8, scale: 1.8 });
    fx.shards(x1, y1, z1, 12, 0.12);
    fx.shakeAt(x0, y0, z0, 4);
    fx.shakeAt(x1, y1, z1, 4);
  }

  function createBeam() {
    const root = new THREE.Group();
    const layers = beamLayers.map(spec => {
      const mesh = new THREE.Mesh(beamGeometry, new THREE.MeshBasicMaterial({ color: spec.color, transparent: true, opacity: spec.opacity, ...GLOW, depthWrite: false, toneMapped: false, fog: false }));
      mesh.frustumCulled = false;
      mesh.renderOrder = 6;
      mesh.userData.noShadow = true;
      root.add(mesh);
      return { mesh, ...spec };
    });
    return { root, layers };
  }

  function dropBeam(i) {
    const [beam] = beams.splice(i, 1);
    group.remove(beam.root);
    spentBeams.push(beam);
  }

  function updateBeams(dt) {
    const cam = ctx.camera?.position;
    for (let i = beams.length - 1; i >= 0; i--) {
      const beam = beams[i];
      beam.age += dt;
      if (beam.age >= RAIL_BEAM_LIFE) { dropBeam(i); continue; }
      const k = beam.age / RAIL_BEAM_LIFE;
      // Far beams keep a minimum width on screen.
      const far = cam ? Math.max(1, Math.min(4, cam.distanceTo(beam.root.position) / 45)) : 1;
      for (const layer of beam.layers) {
        const w = layer.width * far * (0.55 + 1.1 * k);
        layer.mesh.scale.set(w, w, beam.length);
        layer.mesh.material.opacity = layer.opacity * (1 - k) ** 1.6;
      }
    }
  }

  function updateRailgun(view, dt) {
    updateTurret(view, dt);
    const t = time - view.chargeAt, charging = view.chargeFor > 0 && t < view.chargeFor + 0.6 && view.stage < 3;
    view.orb.visible = view.halo.visible = charging;
    for (const ring of view.rings) ring.visible = charging;
    if (!charging) return;
    const k = Math.min(1, t / view.chargeFor), flicker = 0.9 + 0.1 * Math.sin(time * 43 + view.seed);
    view.orb.scale.setScalar((0.08 + 0.34 * k * k) * flicker);
    view.halo.scale.setScalar((0.3 + 1.25 * k * k) * flicker);
    view.halo.material.opacity = 0.1 + 0.34 * k;
    view.leds[0].material.color.setHex(Math.sin(time * (10 + 26 * k)) > 0 ? 0xbff4ff : 0x0b3a5c);
    view.rings.forEach((ring, i) => {
      const run = (t * (0.8 + 1.6 * k) + i / 3) % 1;
      ring.position.z = -1 - run * (RAIL_MUZZLE - 1);
      ring.scale.setScalar(1.15 - 0.45 * run);
      ring.material.opacity = 0.5 * k * Math.sin(run * Math.PI);
    });
  }

  function teslaArc([, id, points, numbers]) {
    const view = views.get(id), fx = ctx.fx;
    if (view?.kind === 'tesla') { view.zapAt = time; assembly.finish(view); }
    if (!Array.isArray(points) || !near(points[0], points[1], points[2])) return;
    for (let i = 3, hop = 0; i + 2 < points.length; i += 3, hop++) {
      const from = [points[i - 3], points[i - 2], points[i - 1]], to = [points[i], points[i + 1], points[i + 2]];
      bolts.add(from, to, { life: 0.5, delay: hop * 0.055, width: hop ? 0.85 : 1.35, forks: hop ? 2 : 4 });
      fx?.sparks(to[0], to[1], to[2], 9, { color: 0x9fe4ff, speed: 7, size: 0.95, life: 0.42 });
      fx?.emit('ember', to, { count: 4, scale: 0.8, color: [0.5, 0.85, 1] });
    }
    fx?.sparks(points[0], points[1], points[2], 14, { color: 0xcff4ff, speed: 9, size: 1.1, life: 0.35 });
    fx?.shakeAt(points[0], points[1], points[2], 1.6);
    for (const n of numbers ?? []) ctx.units?.hit?.(unitIdFor(n));
  }

  function flameJet([, id, yaw, pitch, firing]) {
    const view = views.get(id);
    if (view?.kind !== 'flame') return;
    if (firing) assembly.finish(view);
    view.yaw = yaw; view.pitch = pitch;
    view.firing = !!firing; view.firingAt = time;
  }

  function flameBurn(entry) {
    const until = time + entry[1] / 1000;
    for (let i = 2; i < entry.length; i++) burning.set(entry[i], { until, puffAt: 0 });
  }

  function mortarFire([, id, fx0, fy0, fz0, tx, ty, tz, ms, radius]) {
    const view = views.get(id), fx = ctx.fx;
    if (view?.kind === 'mortar') {
      assembly.finish(view);
      view.aimYaw = Math.atan2(-(tx - fx0), -(tz - fz0));
      view.yaw = view.aimYaw;
      view.recoil = 1;
      view.lastShot = time;
    }
    if (!fx || (!near(fx0, fy0, fz0) && !near(tx, ty, tz))) return;
    const key = `lob:${++lobSerial}`;
    fx.telegraph(tx, ty, tz, radius, ms, 'mortarpit', key);
    fx.emit('fire', [fx0, fy0, fz0], { count: 12, scale: 1.3 });
    fx.emit('smoke', [fx0, fy0, fz0], { count: 12, scale: 1.7 });
    fx.emit('dust', [fx0, fy0 - 1.6, fz0], { count: 10, scale: 1.5 });
    fx.sparks(fx0, fy0, fz0, 16, { speed: 11, size: 1.1, life: 0.45 });
    fx.shakeAt(fx0, fy0, fz0, 2.6);
    const mesh = new THREE.Mesh(lobGeometry, lobMaterial);
    mesh.userData.noShadow = true;
    mesh.frustumCulled = false;
    mesh.position.set(fx0, fy0, fz0);
    group.add(mesh);
    const d = Math.hypot(tx - fx0, tz - fz0);
    lobs.push({ mesh, key, from: [fx0, fy0, fz0], to: [tx, ty, tz], age: 0, life: ms / 1000, puffAt: 0, apex: Math.max(14, Math.min(40, d * 0.38)) });
  }

  /** Flak has caught a shell on its way: it bursts up there and the ring below goes out. */
  function mortarDown([, tx, ty, tz, x, y, z]) {
    const i = lobs.findIndex(l => Math.abs(l.to[0] - tx) + Math.abs(l.to[1] - ty) + Math.abs(l.to[2] - tz) < 0.1), fx = ctx.fx;
    if (i >= 0) { group.remove(lobs[i].mesh); fx?.tend?.(lobs[i].key); lobs.splice(i, 1); }
    if (!fx || ![x, y, z].every(Number.isFinite)) return;
    fx.sparks(x, y, z, 26, { speed: 13, size: 1.2, life: 0.5 });
    fx.emit('fire', [x, y, z], { count: 8, scale: 1.6 });
    fx.emit('smoke', [x, y, z], { count: 9, scale: 2.2, color0: [0.05, 0.045, 0.04], color1: [0.2, 0.19, 0.18] });
  }

  function updateTesla(view, dt) {
    const p = view.root.position, since = time - view.zapAt;
    const charge = Math.min(1, since / 2.3), flash = Math.max(0, 1 - since / 0.45);
    const hurt = Math.min(2, view.stage), ruined = hurt === 2;
    // A damaged coil cuts out in stutters, a ruined one far more often.
    const dropout = hurt && Math.sin(time * 7.3 + view.seed) + Math.sin(time * 17.1) > (ruined ? 0.6 : 1.6) ? 0.45 : 1;
    const flicker = (0.9 + 0.1 * Math.sin(time * 31 + view.seed)) * dropout;
    view.orb.material.color.setHex(TESLA_GLOW[hurt][0]);
    view.halo.material.color.setHex(TESLA_GLOW[hurt][1]);
    view.orb.scale.setScalar((0.27 + 0.1 * charge + 0.2 * flash) * flicker);
    view.halo.scale.setScalar((0.55 + 0.55 * charge + 1.7 * flash) * flicker);
    view.halo.material.opacity = (0.07 + 0.13 * charge + 0.42 * flash) * (ruined ? 1.5 : 1);
    if (time >= view.crackleAt && view.age > 0.8 && near(p.x, p.y, p.z)) {
      view.crackleAt = time + (0.18 + Math.random() * 0.75) * (1.4 - charge) * (ruined ? 0.45 : 1);
      const a = Math.random() * Math.PI * 2, low = Math.random() < (ruined ? 0.75 : 0.3);
      const to = low ? [p.x + Math.cos(a) * 0.8, p.y + 3, p.z + Math.sin(a) * 0.8] : [p.x + Math.cos(a) * 1.05, p.y + 5.9, p.z + Math.sin(a) * 1.05];
      bolts.add([p.x, p.y + 6.3, p.z], to, { life: 0.16, width: 0.45, forks: low ? 1 : 0 });
    }
    view.leds[0].material.color.setHex(view.stage === 2 ? (Math.sin(time * 9) > 0 ? 0xff2a1a : 0x330604) : 0x49d8ff);
  }

  function updateFlame(view, dt) {
    const spec = TURRETS.flame, p = view.root.position;
    const firing = view.firing && time - view.firingAt < 0.8;
    view.power += ((firing ? 1 : 0) - view.power) * Math.min(1, dt * (firing ? 9 : 6));
    let goalYaw = view.yaw, goalPitch = view.pitch;
    if (time - view.firingAt > 2.5) { goalYaw = view.facingYaw + Math.sin(time * 0.35 + view.seed) * 0.6; goalPitch = -0.12; }
    const k = Math.min(1, dt * 9);
    view.head.rotation.y += wrap(goalYaw - view.head.rotation.y) * k;
    view.gun.rotation.x += (goalPitch - view.gun.rotation.x) * k;
    view.recoil = firing ? 0.6 + 0.4 * Math.sin(time * 37) : 0;
    view.barrel.position.z = spec.kick * view.recoil;
    view.jet.visible = view.power > 0.02;
    view.jetMaterial.uniforms.time.value = time + view.seed;
    view.jetMaterial.uniforms.power.value = view.power;
    view.jet.scale.set(1, 1, 0.55 + 0.45 * view.power);
    if (firing && time >= view.puffAt && near(p.x, p.y, p.z)) {
      view.puffAt = time + 0.07;
      const yaw = view.head.rotation.y, pitch = view.gun.rotation.x, cp = Math.cos(pitch);
      const dir = [-Math.sin(yaw) * cp, Math.sin(pitch), -Math.cos(yaw) * cp];
      const at = r => [p.x + dir[0] * r, p.y + spec.pivotY + dir[1] * r, p.z + dir[2] * r];
      ctx.fx?.emit('fire', at(2.2), { count: 4, dir, spread: FLAME_HALF * 0.7, speed: 5, scale: 1.1 });
      ctx.fx?.emit('fire', at(5 + Math.random() * (view.reach - 7)), { count: 3, scale: 1.7, jitter: 1.2 });
      ctx.fx?.emit('ember', at(6), { count: 3, dir, spread: FLAME_HALF, speed: 4, scale: 1 });
      if (Math.random() < 0.35) ctx.fx?.emit('smoke', at(view.reach * 0.8), { count: 2, scale: 1.6 });
    }
    view.leds[0].material.color.setHex(view.stage === 2 ? (Math.sin(time * 9) > 0 ? 0xff2a1a : 0x330604) : firing ? 0xff7a1a : 0x49d8ff);
  }

  function updateMortar(view, dt) {
    const spec = TURRETS.mortar;
    const goal = view.aimYaw ?? view.facingYaw;
    view.head.rotation.y += wrap(goal - view.head.rotation.y) * Math.min(1, dt * (time - view.lastShot < 0.6 ? 14 : 3));
    // Cracked: the tube sits crooked under a slow amber light. Ruined: it has slumped, red alarm.
    view.gun.rotation.x = MORTAR_PITCH - (view.stage === 2 ? 0.24 : view.stage === 1 ? 0.08 : 0);
    view.gun.rotation.z = view.stage === 2 ? 0.18 : view.stage === 1 ? 0.06 : 0;
    view.recoil = Math.max(0, view.recoil - view.recoil * spec.settle * dt);
    view.barrel.position.z = spec.kick * view.recoil;
    view.leds[0].material.color.setHex(view.stage === 2 ? (Math.sin(time * 9) > 0 ? 0xff2a1a : 0x330604)
      : view.stage === 1 ? (Math.sin(time * 3.5) > 0 ? 0xffb000 : 0x3a2600) : time - view.lastShot < 1.5 ? 0xffa21a : 0x49d8ff);
  }

  function updatePoweredFx(dt) {
    bolts.update(dt);
    for (let i = lobs.length - 1; i >= 0; i--) {
      const s = lobs[i];
      s.age += dt;
      const k = Math.min(1, s.age / s.life);
      const x = s.from[0] + (s.to[0] - s.from[0]) * k, z = s.from[2] + (s.to[2] - s.from[2]) * k;
      const y = s.from[1] + (s.to[1] - s.from[1]) * k + 4 * s.apex * k * (1 - k);
      s.mesh.position.set(x, y, z);
      const c = ctx.camera?.position;
      s.mesh.scale.setScalar(Math.max(0.3, c ? Math.hypot(c.x - x, c.y - y, c.z - z) * 0.006 : 0.3));
      if (s.age >= s.puffAt) {
        s.puffAt = s.age + 0.06;
        ctx.fx?.emit('smoke', [x, y, z], { count: 1, scale: 0.85, speed: 0.2 });
        ctx.fx?.emit('ember', [x, y, z], { count: 2, scale: 0.7, speed: 0.3 });
      }
      if (s.age >= s.life) {
        group.remove(s.mesh);
        lobs.splice(i, 1);
        if (near(x, y, z)) {
          ctx.fx?.shards(x, y + 0.4, z, 18, 0.14);
          ctx.fx?.emit('dust', [x, y + 0.3, z], { count: 18, scale: 2.4 });
          ctx.fx?.emit('fire', [x, y + 0.6, z], { count: 10, scale: 1.8 });
          ctx.fx?.shakeAt(x, y, z, 6);
        }
      }
    }
    for (const [n, b] of burning) {
      const unit = time < b.until ? ctx.units?.get?.(n) : null;
      if (!unit) { burning.delete(n); continue; }
      if (time < b.puffAt || unit.present === false || !near(unit.x, unit.y, unit.z)) continue;
      b.puffAt = time + 0.13;
      const h = unit.def?.height ?? 1.6, r = unit.def?.radius ?? 0.4;
      ctx.fx?.emit('fire', [unit.x + (Math.random() - 0.5) * r * 1.6, unit.y + h * (0.25 + Math.random() * 0.7), unit.z + (Math.random() - 0.5) * r * 1.6], { count: 2, scale: 0.6 + r });
      if (Math.random() < 0.25) ctx.fx?.emit('smoke', [unit.x, unit.y + h, unit.z], { count: 1, scale: 0.9 });
    }
  }

  function mineSet([, id, mask, ys]) {
    const view = views.get(id);
    view?.mines?.forEach((mine, i) => {
      mine.alive = !!(mask >> i & 1);
      mine.node.visible = mine.alive;
      if (Number.isFinite(ys?.[i])) mine.node.position.y = ys[i] - view.root.position.y;
    });
  }

  function mineBoom([, id, index, x, y, z]) {
    const mine = views.get(id)?.mines?.[index];
    if (mine) { mine.alive = false; mine.node.visible = false; }
    if (!near(x, y, z)) return;
    ctx.fx?.shards(x, y + 0.3, z, 14, 0.11);
    ctx.fx?.emit('dust', [x, y + 0.3, z], { count: 10, scale: 1.4 });
  }

  function updateTurret(view, dt) {
    const spec = TURRETS[view.kind], p = view.root.position;
    let goalYaw, goalPitch = 0;
    const unit = view.target ? ctx.units?.get?.(view.target) : null;
    if (unit && unit.present !== false) {
      const dx = unit.x - p.x, dz = unit.z - p.z, dy = unit.y + (unit.def?.height ?? 2) * 0.6 - (p.y + spec.pivotY);
      goalYaw = Math.atan2(-dx, -dz);
      goalPitch = Math.atan2(dy, Math.hypot(dx, dz));
    } else {
      goalYaw = view.facingYaw + Math.sin(time * 0.35 + view.seed) * 0.75;
      goalPitch = view.stage === 2 ? -0.12 : 0.03;
      if (view.boot > 0) {
        // Just finished: one quick sweep of its servos to either side.
        view.yaw = view.facingYaw + Math.sin((1.6 - view.boot) * 7.2) * 0.55 * Math.min(1, view.boot);
        view.pitch = Math.sin((1.6 - view.boot) * 9) * 0.16 * Math.min(1, view.boot);
      }
    }
    // Straight after a round the head holds the line it fired along.
    if (time - view.lastShot > 0.25) {
      const step = spec.turn * (unit ? 1 : 0.25) * dt;
      view.yaw = wrap(view.yaw + Math.max(-step, Math.min(step, wrap(goalYaw - view.yaw))));
      view.pitch += Math.max(-step, Math.min(step, goalPitch - view.pitch));
    }
    view.head.rotation.y = view.yaw;
    view.gun.rotation.x = view.pitch;
    view.gun.rotation.z = view.stage === 2 ? 0.11 : view.stage === 1 ? 0.035 : 0;
    view.recoil = Math.max(0, view.recoil - view.recoil * spec.settle * dt);
    view.barrel.position.z = spec.kick * view.recoil;
    view.gun.position.z = 0;
    const l = view.leds[0].material.color;
    if (view.stage === 2) l.setHex(Math.sin(time * 9 + view.seed) > 0 ? 0xff2a1a : 0x330604);
    else l.setHex(unit ? 0xffa21a : 0x49d8ff);
  }

  function updateDamage(view, dt) {
    const worn = view.kind === 'mines' ? 0 : Math.max(0, Math.min(1, 1 - view.hp / Math.max(1, view.maxHp)));
    // A structure under construction is whole: health alone darkens it only once it cracks.
    const want = view.stage > 0 ? worn : 0;
    view.uniforms.defDamage.value += (want - view.uniforms.defDamage.value) * Math.min(1, dt * 6);
    view.flash = Math.max(0, view.flash - dt * 7);
    view.uniforms.defFlash.value = view.flash;
    if (!view.stage || view.kind === 'mines') return;
    const p = view.root.position, top = view.kind === 'tesla' ? TESLA.top : TURRETS[view.kind]?.top ?? 1.1;
    if (time >= view.smokeAt && near(p.x, p.y, p.z)) {
      view.smokeAt = time + (view.stage === 2 ? 0.28 : 0.85);
      ctx.fx?.emit('smoke', [p.x, p.y + top, p.z], { count: view.stage, scale: view.stage === 2 ? 1 : 0.6 });
      if (view.stage === 2 && TURRETS[view.kind]) ctx.fx?.emit('fire', [p.x + 0.4, p.y + top - 0.5, p.z + 0.3], { count: 2, scale: 0.55 });
    }
    if (view.stage === 2 && time >= view.sparkAt && near(p.x, p.y, p.z)) {
      view.sparkAt = time + 0.5 + Math.random() * 1.2;
      ctx.fx?.sparks(p.x + Math.random() - 0.5, p.y + top - 0.2, p.z + Math.random() - 0.5, 6, { speed: 4, size: 0.7, life: 0.4 });
    }
  }

  if (ctx.fx) {
    ctx.fx.registerStyle('mgturret', { color: '#fff08a', width: 1.5, len: 15 });
    ctx.fx.registerStyle('atturret', { color: '#ffc46a', width: 3.4, len: 26 });
    ctx.fx.registerStyle('mortarpit', { color: '#55d8ff', blast: 'shell' });
    ctx.fx.registerStyle('flakshell', { color: '#ffb84a', blast: 'bolt' });
    ctx.fx.registerStyle('sabot', { color: '#fff3d0', width: 2.2, len: 70 });
  }

  /** One of every kind, kept for its programs. */
  const samples = [];

  return {
    warm(target) {
      // Pre-register common straight & corner wall-mount platform masks for 2x2 and 3x3 turrets.
      for (const mask of [0b0101, 0b1010, 0b0011, 0b1100, 0b0111, 0b1011, 0b1101, 0b1110]) batch.shape(mountGeoFor('mgturret', mask));
      for (const mask of [0b010010010, 0b000111000]) batch.shape(mountGeoFor('atturret', mask));
      for (const kind of Object.keys(BUILDERS)) {
        const view = createView(`sample-${kind}`, kind, 0, 0, 0, 0);
        if (TOWER_MODS[kind]) for (const slot of [1, 2]) setModule(view, slot, false);
        // Its shapes are in the batch now; what stays are the glows, jets and rings.
        for (const node of [...view.nodes.splice(0), ...view.extras.splice(0), ...view.leds.splice(0)]) batch.release(node);
        views.delete(view.id);
        samples.push(view);
        target.add(view.root);
      }
      spentBeams.push(createBeam());
      target.add(new THREE.Mesh(shellGeometry, shellMaterial), new THREE.Mesh(lobGeometry, lobMaterial), spentBeams[0].root);
    },
    onState(state) {
      const list = state?.structures;
      if (!list || list === rows) return;
      rows = list;
      syncRows(list);
    },
    onEvent(entry) {
      switch (entry[0]) {
        case 'turret_shot': shot(entry); break;
        case 'turret_aim': { const view = views.get(entry[1]); if (view) view.target = entry[2]; break; }
        case 'mine_boom': mineBoom(entry); break;
        case 'mine_set': mineSet(entry); break;
        case 'tesla_arc': teslaArc(entry); break;
        case 'flame_jet': flameJet(entry); break;
        case 'flame_burn': flameBurn(entry); break;
        case 'mortar_fire': mortarFire(entry); break;
        case 'mortar_down': mortarDown(entry); break;
        case 'rail_charge': railCharge(entry); break;
        case 'rail_beam': railBeam(entry); break;
        case 'crate_use': { const view = views.get(entry[1]); if (view) view.used = time; break; }
        case 'wall': {
          const view = entry[2] === 3 ? views.get(entry[1]) : null;
          if (view) destroyView(view);
          break;
        }
      }
    },
    update(dt) {
      time += dt;
      for (const view of views.values()) {
        if (view.gone && time >= view.gone) { removeView(view); continue; }
        view.age += dt;
        if (view.boot > 0) view.boot = Math.max(0, view.boot - dt);
        if (!view.head && view.kind !== 'tesla') {
          const rise = Math.min(1, view.age / 0.45);
          view.root.scale.y = 0.15 + 0.85 * (1 - (1 - rise) ** 3);
        }
        if (assembly.busy(view)) { updateDamage(view, dt); continue; }
        if (view.kind === 'tesla') updateTesla(view, dt);
        else if (view.kind === 'flame') updateFlame(view, dt);
        else if (view.kind === 'mortar') updateMortar(view, dt);
        else if (view.kind === 'railgun') updateRailgun(view, dt);
        else if (view.head) updateTurret(view, dt);
        else if (view.mines) {
          for (let i = 0; i < view.leds.length; i++) {
            const phase = (time + i * 0.23 + view.seed * 0.1) % 1.15, on = phase < 0.16;
            view.leds[i].material.color.setHex(on ? 0xff2a1a : 0x4a0906);
            view.leds[i].scale.setScalar(on ? 0.085 : 0.055);
          }
        } else {
          const k = Math.max(0, 1 - (time - view.used) / 0.9);
          // Amber once cracked, the other defences' red blink when it is about to break.
          view.leds[0].material.color.setHex(view.stage === 2 ? (Math.sin(time * 9 + view.seed) > 0 ? 0xff2a1a : 0x330604)
            : k > 0 ? 0x6dff9a : view.stage === 1 ? 0xffa21a : 0x1d7a3e);
          view.leds[0].scale.setScalar((view.stage === 2 ? 0.11 : 0.07) + 0.05 * k);
          const wave = (time * 0.7) % 1;
          view.ring.scale.setScalar(1.5 + 2.1 * wave);
          view.ring.material.opacity = k * 0.5 * (1 - wave);
          view.ring.visible = k > 0;
        }
        updateDamage(view, dt);
      }
      assembly.update(dt, time);
      updatePoweredFx(dt);
      updateBeams(dt);
      for (let i = shells.length - 1; i >= 0; i--) {
        const s = shells[i];
        s.age += dt;
        const k = Math.min(1, s.age / s.life);
        s.mesh.position.set(s.from[0] + (s.to[0] - s.from[0]) * k, s.from[1] + (s.to[1] - s.from[1]) * k, s.from[2] + (s.to[2] - s.from[2]) * k);
        if (s.age >= s.life) { group.remove(s.mesh); shells.splice(i, 1); }
      }
      for (let i = wrecks.length - 1; i >= 0; i--) {
        const w = wrecks[i], h = w.head;
        w.age += dt;
        w.vy -= 18 * dt;
        h.position.x += w.vx * dt; h.position.z += w.vz * dt;
        h.position.y = Math.max(w.floor, h.position.y + w.vy * dt);
        if (h.position.y > w.floor) { h.rotation.x += 2.6 * dt; h.rotation.z += 1.8 * dt; }
        else { w.vx *= 1 - Math.min(1, dt * 6); w.vz *= 1 - Math.min(1, dt * 6); }
        if (w.age > 2.2) h.scale.setScalar(Math.max(0.01, 1 - (w.age - 2.2) / 0.6));
        if (w.age > 2.8) { h.removeFromParent(); for (const node of w.nodes) batch.release(node); wrecks.splice(i, 1); }
      }
      for (const root of moved.children) root.updateMatrixWorld();
      batch.sync();
    },
    dispose() {
      for (const view of [...views.values(), ...samples]) removeView(view);
      wrecks.length = 0;
      batch.dispose();
      shared.material.dispose();
      while (beams.length) dropBeam(0);
      for (const beam of spentBeams) for (const layer of beam.layers) layer.mesh.material.dispose();
      beamGeometry.dispose(); chargeRingGeometry.dispose();
      shells.length = 0;
      lobs.length = 0;
      burning.clear();
      assembly.dispose();
      disposeModGeometry();
      bolts.dispose();
      jetGeometry.dispose(); orbGeometry.dispose(); lobGeometry.dispose(); lobMaterial.dispose();
      for (const parts of geometries.values()) for (const g of Object.values(parts)) g.dispose();
      geometries.clear();
      for (const g of mountGeometries.values()) g.dispose();
      mountGeometries.clear();
      shellGeometry.dispose(); ringGeometry.dispose(); shellMaterial.dispose();
      ctx.app?.worldview?.dynamicShadows?.removeCasterRoot(group);
      group.parent?.remove(group);
    },
  };
}
