// Surface skin of the vehicle mesher (plan D3, package K2; voxel-model/skin.js): fixtures for the modes and guards.
//   a stair under 'smooth' turns into a ramp; a 2-voxel bar asked for 'smooth' is demoted to 'bevel' (no crumple);
//   'bevel' gives a box an edge fase of at most 3 cm; the skin stays within 0.45 voxel of the voxel body; triangles
//   wind outward; glass and rods stay voxel and anchor the skin; no skin = today's mesh, byte for byte;
//   every tank part forced to 'smooth' (today's tank, VEHGEO=0) reproduces the VSKIN lane's 11480 triangles +-2 %.
import assert from 'node:assert/strict';
import * as THREE from '../public/js/vendor/three.module.js';
import { VoxelPart, VOXEL } from '../public/js/vehicles/voxel-model/dsl.js';
import { meshVoxelPart } from '../public/js/vehicles/voxel-model/mesher.js';
import { createPaletteResolver } from '../public/js/vehicles/voxel-model/material.js';
import { resetSkinStats, setSkinOverride, skinSpec, skinStats } from '../public/js/vehicles/voxel-model/skin.js';

globalThis.document ??= { createElement: () => ({ getContext: () => new Proxy({}, { get: (o, k) => o[k] ?? (() => {}) }) }) };

let checks = 0;
const check = (ok, message) => { assert.ok(ok, message); checks++; };
const resolve = createPaletteResolver('alpha');
const EPS = 1e-5;

const positionsOf = g => { const p = g.attributes.position; return Array.from({ length: p.count }, (_, i) => [p.getX(i), p.getY(i), p.getZ(i)]); };
/** Largest per-axis distance of any vertex from the 0.2 m lattice (parts at grid 0, pivot 0). */
const maxOffset = g => Math.max(...positionsOf(g).flat().map(v => Math.abs(v - Math.round(v / VOXEL) * VOXEL)));
/** Every triangle winds with its vertex normals (outward), skipping degenerate ones. Returns the triangle normals. */
function windsOutward(g, label) {
  const p = g.attributes.position, n = g.attributes.normal, index = g.index.array;
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), vn = new THREE.Vector3();
  const faces = [];
  let wrong = 0;
  for (let t = 0; t < index.length; t += 3) {
    a.fromBufferAttribute(p, index[t]); b.fromBufferAttribute(p, index[t + 1]); c.fromBufferAttribute(p, index[t + 2]);
    const face = b.clone().sub(a).cross(c.clone().sub(a));
    const area = face.length() / 2;
    if (area < 1e-9) continue;
    vn.set(0, 0, 0);
    for (let k = 0; k < 3; k++) vn.add(new THREE.Vector3().fromBufferAttribute(n, index[t + k]));
    if (face.dot(vn) <= 0) wrong++;
    faces.push({ n: face.normalize(), area, centre: a.clone().add(b).add(c).divideScalar(3) });
  }
  check(wrong === 0, `${label}: ${wrong} triangles wind against their normals`);
  return faces;
}
/** Signed volume by the divergence theorem (positive when the shell winds outward). */
function volume(g) {
  const p = g.attributes.position, index = g.index.array;
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  let v = 0;
  for (let t = 0; t < index.length; t += 3) {
    a.fromBufferAttribute(p, index[t]); b.fromBufferAttribute(p, index[t + 1]); c.fromBufferAttribute(p, index[t + 2]);
    v += a.dot(b.clone().cross(c)) / 6;
  }
  return v;
}
const sameGeometry = (a, b) => {
  if (!a || !b) return a === b;
  const names = Object.keys(a.attributes).sort();
  if (names.join() !== Object.keys(b.attributes).sort().join()) return false;
  for (const name of names) if (Buffer.compare(Buffer.from(a.attributes[name].array.buffer), Buffer.from(b.attributes[name].array.buffer)) !== 0) return false;
  return Buffer.compare(Buffer.from(a.index.array.buffer), Buffer.from(b.index.array.buffer)) === 0;
};

// --- No skin is today's mesh, byte for byte (null, false, the 'off' override) --------------------
{
  const part = new VoxelPart('plain').box([0, 0, 0], [1.2, 0.8, 1.6], 'paint').box([0.4, 0.8, 0.4], [0.6, 1.4, 0.6], 'steel');
  const today = meshVoxelPart(part, resolve);
  for (const skin of [null, false, undefined]) check(sameGeometry(today.opaque, meshVoxelPart(part, resolve, { skin }).opaque), `skin ${skin} keeps today's mesh`);
  setSkinOverride('off');
  check(sameGeometry(today.opaque, meshVoxelPart(part, resolve, { skin: 'smooth' }).opaque), "the 'off' override keeps today's mesh");
  setSkinOverride(null);
  check(!sameGeometry(today.opaque, meshVoxelPart(part, resolve, { skin: 'smooth' }).opaque), 'a skin changes the mesh');
}

// --- 'smooth': a stair becomes a ramp; outward winding; no growth past 0.45 voxel ---------------------
{
  // Six steps of one voxel rise per voxel run, 6 voxels wide: thick enough for 'smooth' on every axis.
  const stair = new VoxelPart('stair');
  for (let z = 0; z < 6; z++) stair.box([0, 0, z * VOXEL], [1.2, (6 - z) * VOXEL, (z + 1) * VOXEL], 'steel');
  const plain = meshVoxelPart(stair, resolve).opaque;
  resetSkinStats();
  const smooth = meshVoxelPart(stair, resolve, { skin: skinSpec('smooth') }).opaque;
  const stats = skinStats();
  check(stats.parts === 1 && stats.verticesMoved > 20 && stats.demoted === 0, `skin stats count the part (${JSON.stringify(stats)})`);
  const faces = windsOutward(smooth, 'smooth stair');
  // Top of the stair, away from the side walls: the step treads and risers become one slope (normal ~ (0, 1, 1)/sqrt 2).
  const slope = new THREE.Vector3(0, 1, 1).normalize();
  let sloped = 0, stepped = 0;
  for (const f of faces) {
    if (f.centre.x < 0.3 || f.centre.x > 0.9 || f.centre.z < 0.25 || f.centre.z > 1.0 || f.n.y + f.n.z < 0.5) continue;
    if (f.n.dot(slope) > 0.95) sloped += f.area; else stepped += f.area;
  }
  check(sloped > 3 * stepped, `the stair turns into a ramp (sloped ${sloped.toFixed(3)} m2, stepped ${stepped.toFixed(3)} m2)`);
  plain.computeBoundingBox(); smooth.computeBoundingBox();
  const grow = 0.45 * VOXEL + EPS;
  check(smooth.boundingBox.min.toArray().every((v, i) => v >= plain.boundingBox.min.getComponent(i) - grow)
    && smooth.boundingBox.max.toArray().every((v, i) => v <= plain.boundingBox.max.getComponent(i) + grow), 'the skin grows the bounds by at most 0.45 voxel');
  check(maxOffset(smooth) <= 0.45 * VOXEL + EPS, `no vertex leaves its dual cell (${maxOffset(smooth).toFixed(4)} m)`);
  check(volume(smooth) > 0 && volume(smooth) < volume(plain), 'the smoothed stair is a closed outward shell, inside the voxel body');
}

// --- Guard: a 2-voxel bar asked for 'smooth' is demoted to 'bevel' (no crumple) ----------------------
{
  const bar = new VoxelPart('bar').box([0, 0, 0], [2 * VOXEL, 2 * VOXEL, 10 * VOXEL], 'steel');
  resetSkinStats();
  const g = meshVoxelPart(bar, resolve, { skin: 'smooth' }).opaque;
  check(skinStats().demoted === 1, `the thin bar is demoted (${JSON.stringify(skinStats())})`);
  check(maxOffset(g) <= 0.15 * VOXEL + EPS, `the demoted bar moves at most 3 cm (${maxOffset(g).toFixed(4)} m)`);
  windsOutward(g, 'demoted bar');
  // The same thickness test does not demote a 4-voxel block.
  const block = new VoxelPart('block').box([0, 0, 0], [4 * VOXEL, 4 * VOXEL, 10 * VOXEL], 'steel');
  resetSkinStats();
  const thick = meshVoxelPart(block, resolve, { skin: 'smooth' }).opaque;
  check(skinStats().demoted === 0 && maxOffset(thick) > 0.15 * VOXEL, `a 4-voxel block stays smooth (${maxOffset(thick).toFixed(4)} m)`);
}

// --- 'bevel': a box gets an edge fase of at most 3 cm, keeps its creases and its lip --------------------
{
  const box = new VoxelPart('box').box([0, 0, 0], [1.2, 1.2, 1.2], 'steel');
  const g = meshVoxelPart(box, resolve, { skin: 'bevel' }).opaque;
  const offset = maxOffset(g);
  check(offset <= 0.03 + EPS && offset > 0.005, `bevel fase within (0.5, 3] cm (${(offset * 100).toFixed(2)} cm)`);
  const faces = windsOutward(g, 'bevel box');
  const centre = new THREE.Vector3(0.6, 0.6, 0.6);
  check(faces.every(f => f.n.dot(f.centre.clone().sub(centre)) > 0), 'every bevel triangle faces away from the box centre');
  const edge = g.attributes.aEdge.array;
  check(edge.some(v => v > 0), 'hard convex edges keep the highlight lip');
  // Plate interiors stay merged and on the lattice: a 6^3 box keeps far fewer quads than one per voxel face.
  check(g.userData.triangles < 6 * 36 * 2, `plate interiors stay merged (${g.userData.triangles} triangles)`);
}

// --- Glass is never skinned and anchors the skin; rods and specks stay voxel ---------------------------
{
  const cab = new VoxelPart('cab').box([0, 0, 0], [1.2, 1.2, 1.2], 'steel').carve([0.2, 0.8, -0.2], [1.0, 1.2, 0.2]).box([0.2, 0.8, 0], [1.0, 1.2, 0.2], 'glass')
    .box([0.6, 1.2, 0.6], [0.8, 2.0, 0.8], 'steel');
  const plain = meshVoxelPart(cab, resolve), skinned = meshVoxelPart(cab, resolve, { skin: 'smooth' });
  check(skinned.glass && sameGeometry(plain.glass, skinned.glass), 'glass meshes exactly as today');
  // Opaque vertices on the pane's rim and along the rod stay on the lattice (no crack against voxel faces).
  const pinnedOk = positionsOf(skinned.opaque).every(([x, y, z]) => {
    const nearGlass = x > 0.2 - EPS && x < 1.0 + EPS && y > 0.8 - EPS && z < 0.2 + EPS;
    const onRod = y > 1.2 - EPS && x > 0.6 - EPS && x < 0.8 + EPS && z > 0.6 - EPS && z < 0.8 + EPS;
    if (!nearGlass && !onRod) return true;
    return [x, y, z].every(v => Math.abs(v - Math.round(v / VOXEL) * VOXEL) < EPS);
  });
  check(pinnedOk, 'vertices touching glass or the rod stay on the lattice');
  windsOutward(skinned.opaque, 'cab');
}

// --- Today's tank, every part forced to 'smooth', reproduces the VSKIN lane's count (11480 +-2 %) -------
{
  process.env.VEHGEO = '0';
  const profile = await import('../public/js/vehicles/voxel-model/geometry-profile.js');
  profile.setVehicleGeometryOverride?.('0');
  const { VEHICLE_MODEL_FACTORIES } = await import('../public/js/engine/vehicle-view.js');
  const { clearVehicleGeometryCache } = await import('../public/js/vehicles/voxel-model/assemble.js');
  const common = await import('../public/js/vehicles/models/common.js');
  common.forgetBlueprints?.(() => true);
  clearVehicleGeometryCache();
  const today = VEHICLE_MODEL_FACTORIES.tank({ team: 'alpha' }).stats.triangles;
  setSkinOverride('smooth');
  clearVehicleGeometryCache();
  const forced = VEHICLE_MODEL_FACTORIES.tank({ team: 'alpha' }).stats.triangles;
  setSkinOverride(null);
  // The override is part of the geometry cache key: dropping it must not serve the skinned entries.
  const after = VEHICLE_MODEL_FACTORIES.tank({ team: 'alpha' }).stats.triangles;
  clearVehicleGeometryCache();
  check(after === today, `without the override the cache serves today's tank again (${after})`);
  check(today === 5972, `today's tank (VEHGEO=0) has 5972 triangles (${today})`);
  check(Math.abs(forced / 11480 - 1) <= 0.02, `tank forced smooth: ${forced} triangles vs the lane's 11480`);
}

console.log(`vehicle-skin-test: ${checks} checks passed`);
