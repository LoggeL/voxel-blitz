// Voxel vehicle pipeline (DSL, greedy mesher with AO and edge lip, class
// material) and the five Conquest hulls: draw and triangle budgets, contract
// mount rigs, seat anchors against vehicleSeats(), muzzles against the
// server's mountPose, team camouflage hue separation, wreck and fragments.
// Less-blocky vehicles (plan rows V2, V4, V5): the hue is area-weighted and pinned relative to
// today's hulls (veh-base), and so are draw calls, the hull bounding box (without whips and
// rotors), wheel radius and centring, seat/mount/lamp anchors and muzzle tips.
// `--print-pins` measures the current tree and prints the PINS table instead of checking it.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import * as THREE from '../public/js/vendor/three.module.js';
import { VoxelPart, VOXEL, snap } from '../public/js/vehicles/voxel-model/dsl.js';
import { meshVoxelPart } from '../public/js/vehicles/voxel-model/mesher.js';
import { createPaletteResolver, createVehicleMaterial, instancedVehicleMaterial, setVehicleMaterialState, VEHICLE_MATERIAL_KEY, TEAM_SCHEMES, camoIndex } from '../public/js/vehicles/voxel-model/material.js';
import { createVehicleFragments, fragmentMaterial } from '../public/js/vehicles/vehicle-fragments.js';
import { VEHICLE_MODEL_FACTORIES, VehicleView } from '../public/js/engine/vehicle-view.js';
import { VEHICLE_TYPE_IDS, vehicleMountOrder } from '../shared/conquest-contract.js';
import { vehicleSeats } from '../shared/vehicle-seats.js';
import { vehicleDef, mountPose } from '../shared/vehicle-defs.js';
import { vehicleSeatPose } from '../shared/vehicles.js';
import { JEEP_WHEEL_RADIUS } from '../public/js/vehicles/models/jeep.js';
import { ARTILLERY_WHEEL_RADIUS } from '../public/js/vehicles/models/artillery.js';
import { CHARACTER_LIGHT_KEY } from '../public/js/engine/shader-warmup.js';

// Crew avatars draw a name label on a canvas: stub only that.
globalThis.document ??= { createElement: () => ({ getContext: () => new Proxy({}, { get: (o, k) => o[k] ?? (() => {}) }) }) };

let checks = 0;
const check = (fn) => { fn(); checks++; };
const near = (a, b, tolerance, label) => assert.ok(Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) <= tolerance,
  `${label}: ${a.map(v => v.toFixed(3))} vs ${b.map(v => v.toFixed(3))}`);

// --- DSL ---------------------------------------------------------------------------
check(() => assert.equal(VOXEL, 0.2));
check(() => assert.equal(snap(0.31), 0.4));
const cube = new VoxelPart('cube').box([0, 0, 0], [0.6, 0.6, 0.6], 'steel');
check(() => assert.equal(cube.size, 27, '0.6 m cube = 3x3x3 voxels'));
cube.carve([0.2, 0.2, 0.2], [0.4, 0.4, 0.4]);
check(() => assert.equal(cube.size, 26, 'carve removes the core'));
cube.paint([0, 0, 0], [0.2, 0.6, 0.6], 'dark');
check(() => assert.equal([...cube.voxels()].filter(v => v[3] === 'dark').length, 9));
const half = new VoxelPart('half').box([0, 0, 0], [0.4, 0.2, 0.2], 'paint', { tag: 'door-right' }).mirrorX();
check(() => assert.equal(half.size, 4, 'mirrorX doubles the voxels'));
check(() => assert.deepEqual(half.tags().sort(), ['door-left', 'door-right'], 'mirrorX swaps left/right tags'));
const wedge = new VoxelPart('wedge').wedge([0, 0, 0], [1, 1, 1], 'paint', { from: 1, to: 0.2 });
const columnHeight = z => [...wedge.voxels()].filter(v => v[2] === z && v[0] === 0).length;
check(() => assert.ok(columnHeight(0) > columnHeight(4), 'wedge tapers along its axis'));
const cylinder = new VoxelPart('cyl', { grid: [0.1, 0, 0] }).cyl([0, 0, 0], 0.33, 0.6, 'x', 'rubber');
check(() => assert.ok(cylinder.size > 0 && cylinder.bounds().max[0] - cylinder.bounds().min[0] === 3, 'cylinder spans its length'));
const roof = new VoxelPart('roof').box([-1, 0, -1], [1, 0.2, 1], 'paint').roundel([0, 0.2, 0], 0.6, [0, 1, 0]);
check(() => assert.ok([...roof.voxels()].some(v => v[3] === 'roundel') && [...roof.voxels()].some(v => v[3] === 'ring'), 'roundel paints disc and ring'));

// --- Greedy mesher: AO, merge, winding, palette attributes ---------------------------
const resolve = createPaletteResolver('alpha');
const solid = new VoxelPart('solid').box([0, 0, 0], [0.6, 0.6, 0.6], 'steel');
const meshed = meshVoxelPart(solid, resolve);
check(() => assert.equal(meshed.triangles, 12, 'a uniform cube merges to 6 quads'));
check(() => assert.equal(meshed.glass, null));
for (const name of ['position', 'normal', 'color', 'aPal', 'aLip', 'aEdge']) check(() => assert.ok(meshed.opaque.attributes[name], `${name} attribute`));
check(() => assert.ok([...meshed.opaque.attributes.aEdge.array].every(mask => mask === 15), 'cube faces have four convex edges (lip)'));
{
  // Outward winding: every triangle's geometric normal agrees with its attribute normal.
  const g = meshed.opaque, p = g.attributes.position, n = g.attributes.normal, index = g.index.array;
  for (let t = 0; t < index.length; t += 3) {
    const [a, b, c] = [index[t], index[t + 1], index[t + 2]].map(i => new THREE.Vector3().fromBufferAttribute(p, i));
    const face = b.clone().sub(a).cross(c.clone().sub(a));
    check(() => assert.ok(face.dot(new THREE.Vector3().fromBufferAttribute(n, index[t])) > 0, 'faces wind outward'));
  }
}
const pal = meshed.opaque.attributes.aPal.array;
check(() => assert.ok(Math.abs(pal[0] - 0.5) < 1e-6 && Math.abs(pal[1] - 0.45) < 1e-6, 'steel roughness and metalness in aPal'));
// An L-shape darkens the inner corner (ambient occlusion in vertex colour).
const corner = new VoxelPart('corner').box([0, 0, 0], [0.4, 0.2, 0.2], 'steel').box([0, 0.2, 0], [0.2, 0.4, 0.2], 'steel');
const cornerMesh = meshVoxelPart(corner, resolve).opaque;
const shades = new Set(); for (let i = 0; i < cornerMesh.attributes.color.count; i++) shades.add(cornerMesh.attributes.color.getX(i).toFixed(4));
check(() => assert.ok(shades.size > 1, 'AO produces more than one shade'));
// Glass voxels mesh separately; faces between glass and opaque are culled.
const canopy = new VoxelPart('canopy').box([0, 0, 0], [0.4, 0.2, 0.2], 'paint').box([0, 0.2, 0], [0.4, 0.4, 0.2], 'glass');
const canopyMesh = meshVoxelPart(canopy, resolve);
check(() => assert.ok(canopyMesh.glass && canopyMesh.opaque, 'glass gets its own geometry'));
// Pivot: parts mesh about their pivot so rigs rotate in place.
const pivoted = meshVoxelPart(new VoxelPart('p', { pivot: [1, 1, 1] }).box([1, 1, 1], [1.2, 1.2, 1.2], 'steel'), resolve).opaque;
pivoted.computeBoundingBox();
check(() => assert.deepEqual(pivoted.boundingBox.min.toArray().map(v => +v.toFixed(6)), [0, 0, 0]));

// --- Class material --------------------------------------------------------------------
const material = createVehicleMaterial();
check(() => assert.ok(material.isMeshStandardMaterial && material.vertexColors));
check(() => assert.ok(material.customProgramCacheKey().startsWith(VEHICLE_MATERIAL_KEY)));
check(() => assert.ok(material.customProgramCacheKey().includes(CHARACTER_LIGHT_KEY), 'character light composed into the program'));
check(() => assert.equal(createVehicleMaterial({ soot: 1 }).customProgramCacheKey(), material.customProgramCacheKey(), 'one constant key per class'));
check(() => assert.equal(material.fog, true, 'hulls are fogged, aircraft included'));
{
  const shader = { uniforms: {}, vertexShader: THREE.ShaderLib.standard.vertexShader, fragmentShader: THREE.ShaderLib.standard.fragmentShader };
  material.onBeforeCompile(shader, null);
  check(() => assert.match(shader.vertexShader, /attribute vec3 aPal;/));
  check(() => assert.match(shader.fragmentShader, /vehicleLip\(\)/));
  check(() => assert.match(shader.fragmentShader, /roughnessFactor = mix\( vVehPal\.x/));
  check(() => assert.match(shader.fragmentShader, /metalnessFactor = mix\( vVehPal\.y/));
  check(() => assert.match(shader.fragmentShader, /voxelLight|charLight/, 'character lighting patch applied first'));
  check(() => assert.equal(shader.uniforms.vehicleState, material.userData.vehicleState));
}
setVehicleMaterialState(material, { soot: 2, lamps: 0.5, burn: 0.3, nearFade: true });
check(() => assert.deepEqual(material.userData.vehicleState.value.toArray(), [1, 0.5, 0.3, 1], 'state is uniform-only and clamped'));
check(() => assert.equal(fragmentMaterial().userData.vehicleState.value.w, 1, 'fragments fade within 2.5 m of the camera'));

// Camo is deterministic and continuous in the hull frame.
check(() => assert.equal(camoIndex(TEAM_SCHEMES.alpha.body, 1.1, 0.5, -2), camoIndex(TEAM_SCHEMES.alpha.body, 1.1, 0.5, -2)));

// --- Hulls -------------------------------------------------------------------------------
// Camo hue of the hull body, area-weighted (a finely tessellated round part must not outvote a
// flat voxel plate): every triangle adds its vertices' saturation-weighted hue vectors times a
// third of its area; grey (s < 0.12) vertices do not vote.
const hueOf = (geometries) => {
  let x = 0, y = 0, area = 0;
  const hsl = {}, color = new THREE.Color();
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c3 = new THREE.Vector3();
  for (const geometry of geometries) {
    const c = geometry.attributes.color, p = geometry.attributes.position;
    const index = geometry.index ? geometry.index.array : Array.from({ length: p.count }, (_, i) => i);
    for (let t = 0; t + 2 < index.length; t += 3) {
      a.fromBufferAttribute(p, index[t]); b.fromBufferAttribute(p, index[t + 1]).sub(a); c3.fromBufferAttribute(p, index[t + 2]).sub(a);
      const w = b.cross(c3).length() / 6;
      for (let k = 0; k < 3; k++) {
        const i = index[t + k];
        color.setRGB(c.getX(i), c.getY(i), c.getZ(i)).getHSL(hsl);
        if (hsl.s < 0.12) continue;
        x += Math.cos(hsl.h * Math.PI * 2) * hsl.s * w; y += Math.sin(hsl.h * Math.PI * 2) * hsl.s * w; area += w;
      }
    }
  }
  return { hue: ((Math.atan2(y, x) / (Math.PI * 2)) + 1) % 1 * 360, area };
};
const hueDelta = (a, b) => { const d = Math.abs(a - b) % 360; return Math.min(d, 360 - d); };

// Today's hulls (veh-base, `--print-pins` on the base tree, 2026-12-06). Never loosen a pin to
// make a model pass; re-pin only when today's geometry itself changes (then from veh-base).
//   draws   draw calls per team (V5: unchanged, instancing kept)
//   hue     area-weighted body hue, WEST and EAST (V2: within HUE_TOLERANCE, separation >= 25)
//   box     hull bounds [minX, minY, minZ, maxX, maxY, maxZ] in the model frame without rotor
//           nodes and transparent meshes; maxY ignores thin tips (whips, antenna posts: see
//           hullBox). V4: no extent grows by more than BOX_GROWTH.
//   wheel   instanced wheel radius about its axle (V4: +-WHEEL_TOLERANCE, ground contact)
//   anchors hash of the seat, mount and emitter anchors at rest, mm (V4: identical)
//   muzzle  geometry tip ahead of each mount muzzle along the bore, m (null: no barrel geometry
//           on the axis). V4: |tip| <= max(MUZZLE_TIP, |base|)
//   (wheel)  design radius per type: the models' wheel constants; tracked hulls ride their
//            roadwheels at 0.33 m (tank.js mountTrackGear)
const WHEEL_DESIGN = { jeep: JEEP_WHEEL_RADIUS, jeep_at: JEEP_WHEEL_RADIUS, artillery: ARTILLERY_WHEEL_RADIUS, tank: 0.33, aa: 0.33 };
const HUE_TOLERANCE = 8, HUE_SEPARATION = 25, BOX_GROWTH = 0.05, WHEEL_TOLERANCE = 0.01, WHEEL_CENTRE = 0.001, MUZZLE_TIP = 0.02;
const PINS = {
  // PINS-BEGIN (generated by --print-pins on veh-base)
  jeep: {draws: 8, hue: [109.5,21.4], box: [-1.2,0.02,-2.4,1.2,2.65,2.2], wheel: 0.45, anchors: "35641fd676a6", muzzle: {"gunner:pintle":0}},
  tank: {draws: 9, hue: [82.6,26.3], box: [-1.8,-0.02,-4.4,1.8,3.4,3], wheel: 0.35, anchors: "c6caaf36b178", muzzle: {"driver:main":-0.231, "driver:coax":null, "commander:rws":-0.1}},
  helicopter: {draws: 8, hue: [145.7,18.6], box: [-2,0,-3.8,2,3.2,3.8], wheel: null, anchors: "697e419d9672", muzzle: {"driver:pods":null, "gunner:chin":-0.1, "gunner:atgm":null}},
  transport: {draws: 9, hue: [79.9,23.8], box: [-2.25,0,-3.8,2.25,3.8,4.6], wheel: null, anchors: "fb44aaa271c5", muzzle: {"door-left:door-left":0, "door-right:door-right":0}},
  plane: {draws: 7, hue: [106.2,22.5], box: [-4.6,0,-5.2,4.6,3.4,4.8], wheel: null, anchors: "8df4b7f1c320", muzzle: {"driver:nose":null, "driver:rails":null, "driver:bombs":null}},
  jeep_at: {draws: 9, hue: [114.4,21.6], box: [-1.2,0.02,-2.4,1.2,2.4,2.2], wheel: 0.45, anchors: "35641fd676a6", muzzle: {"gunner:pintle":-0.2}},
  aa: {draws: 9, hue: [89.5,24.4], box: [-1.8,-0.02,-3.2,1.8,3.8,3], wheel: 0.35, anchors: "d17ccc412feb", muzzle: {"driver:main":0.06, "commander:rws":-0.1}},
  boat: {draws: 8, hue: [157.2,19.5], box: [-1.2,0,-3.75,1.2,2.4,3.6], wheel: null, anchors: "e28c60dde488", muzzle: {"gunner:bow":0}},
  artillery: {draws: 10, hue: [90.1,24.7], box: [-1.4,0.02,-3.8,1.4,3.7,3.6], wheel: 0.55, anchors: "571c6e13e80e", muzzle: {"launcher:pod":0, "top-gunner:ring":0}},
  mortar: {draws: 4, hue: [80.2,33.2], box: [-0.775,-0.005,-0.58,0.4,1.118,0.775], wheel: null, anchors: "a1dbd3a15d52", muzzle: {"operator:tube":0}},
  fpv: {draws: 7, hue: [60.7,30.8], box: [-0.2,0,-0.2,0.2,0.162,0.2], wheel: null, anchors: "da39a3ee5e6b", muzzle: {}},
  // PINS-END
};
const printPins = process.argv.includes('--print-pins');
const measured = {};
const pinFor = (type) => {
  const pin = PINS[type];
  if (!printPins) check(() => assert.ok(pin, `${type} has base pins`));
  return pin;
};

// Bounds of the hull in the model frame. Rotor nodes (main, tail, FPV props) and transparent
// meshes are left out. The top is the highest level at which at least TIP_AREA m2 of surface,
// projected onto the ground plane, lies at or above it: whips and their bases (a few cm2) do not
// count, a roof, turret or cupola does. Today's 0.2 m antenna posts count (0.04 m2 each).
const TIP_AREA = 0.02;
function hullBox(group) {
  group.updateMatrixWorld(true);
  const inverse = new THREE.Matrix4().copy(group.matrixWorld).invert();
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  const tops = [];
  const instance = new THREE.Matrix4(), world = new THREE.Matrix4();
  const v = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()], e1 = new THREE.Vector3(), e2 = new THREE.Vector3();
  group.traverse(object => {
    if (!object.isMesh || !object.geometry?.userData?.vehicleVoxel || object.material.transparent) return;
    for (let o = object; o && o !== group; o = o.parent) if (/rotor|prop/i.test(o.name)) return;
    const local = new THREE.Matrix4().multiplyMatrices(inverse, object.matrixWorld);
    const matrices = object.isInstancedMesh
      ? Array.from({ length: object.count }, (_, i) => { object.getMatrixAt(i, instance); return world.clone().multiplyMatrices(local, instance); })
      : [local];
    const p = object.geometry.attributes.position, index = object.geometry.index.array;
    for (const matrix of matrices) {
      for (let t = 0; t < index.length; t += 3) {
        for (let k = 0; k < 3; k++) v[k].fromBufferAttribute(p, index[t + k]).applyMatrix4(matrix);
        for (const point of v) for (let axis = 0; axis < 3; axis++) {
          const value = point.getComponent(axis);
          if (value < min[axis]) min[axis] = value;
          if (axis !== 1 && value > max[axis]) max[axis] = value;
        }
        e1.subVectors(v[1], v[0]); e2.subVectors(v[2], v[0]);
        tops.push([Math.max(v[0].y, v[1].y, v[2].y), Math.abs(e1.cross(e2).y) / 2]);
      }
    }
  });
  tops.sort((a, b) => b[0] - a[0]);
  let acc = 0;
  for (const [top, area] of tops) { acc += area; if (acc >= TIP_AREA) { max[1] = top; break; } }
  return [...min, ...max].map(value => +value.toFixed(3));
}

// Instanced wheels (axle along X): radius about the axle and the offset of the bounds centre from
// the pivot (a wheel that is not centred wobbles when it spins).
function wheelRows(group) {
  const rows = [];
  group.traverse(object => {
    if (!object.isInstancedMesh || !/wheel/i.test(object.name)) return;
    object.geometry.computeBoundingBox();
    const { min, max } = object.geometry.boundingBox;
    rows.push({ name: object.name, radius: +Math.max(-min.y, max.y, -min.z, max.z).toFixed(3),
      offset: Math.hypot((min.y + max.y) / 2, (min.z + max.z) / 2) });
  });
  return rows;
}

// Seat anchors, mount nodes and muzzles, and emitter anchors at rest, in the model frame (mm).
const mountOrder = (type, model) => { try { return vehicleMountOrder(type); } catch { return Object.keys(model.mounts || {}); } };
function anchorHash(model, type) {
  model.group.updateMatrixWorld(true);
  const inverse = new THREE.Matrix4().copy(model.group.matrixWorld).invert();
  const at = node => node.getWorldPosition(new THREE.Vector3()).applyMatrix4(inverse).toArray().map(value => Math.round(value * 1000));
  const lines = [];
  for (const [id, anchor] of Object.entries(model.seatAnchors || {})) lines.push(`seat ${id} ${at(anchor)}`);
  for (const key of mountOrder(type, model)) {
    const rig = model.mounts?.[key];
    if (!rig) continue;
    lines.push(`mount ${key} ${at(rig.yawNode)} ${at(rig.pitchNode)} ${(rig.muzzles || [rig.muzzle]).map(at).join(' ')}`);
  }
  for (const kind of Object.keys(model.emitters || {}).sort()) {
    const value = model.emitters[kind];
    (Array.isArray(value) ? value : value ? [value] : []).forEach((entry, i) => {
      const node = entry?.isObject3D ? entry : entry?.node;
      if (node?.isObject3D) lines.push(`emitter ${kind}.${i} ${at(node)}`);
    });
  }
  return { hash: createHash('sha1').update(lines.join('\n')).digest('hex').slice(0, 12), lines };
}

// How far the barrel geometry reaches past (+) or short of (-) each mount's first muzzle, along the
// bore, counting vertices of the pitch node's meshes within 0.25 m of the bore axis.
function muzzleTips(model, type) {
  model.group.updateMatrixWorld(true);
  const tips = {};
  const v = new THREE.Vector3(), lateral = new THREE.Vector3();
  for (const key of mountOrder(type, model)) {
    const rig = model.mounts?.[key];
    if (!rig?.muzzle) continue;
    const muzzle = rig.muzzle.getWorldPosition(new THREE.Vector3());
    const dir = new THREE.Vector3(0, 0, -1).transformDirection(rig.muzzle.matrixWorld);
    let best = -Infinity;
    rig.pitchNode.traverse(object => {
      if (!object.isMesh || object.isInstancedMesh || !object.geometry?.userData?.vehicleVoxel) return;
      const p = object.geometry.attributes.position;
      for (let i = 0; i < p.count; i++) {
        v.fromBufferAttribute(p, i).applyMatrix4(object.matrixWorld);
        lateral.subVectors(v, muzzle);
        const along = lateral.dot(dir);
        lateral.addScaledVector(dir, -along);
        if (lateral.length() < 0.25 && along > best) best = along;
      }
    });
    tips[key] = Number.isFinite(best) ? +best.toFixed(3) : null;
  }
  return tips;
}

/** Pin rows shared by the Conquest hulls and the deployables (mortar, FPV). */
function checkPins(type, models) {
  const pin = pinFor(type);
  const alpha = models.alpha;
  const box = hullBox(alpha.group);
  const wheels = wheelRows(alpha.group);
  const anchors = anchorHash(alpha, type);
  const tips = muzzleTips(alpha, type);
  const hues = {};
  for (const team of ['alpha', 'bravo']) {
    const body = [];
    models[team].group.traverse(o => { if (o.isMesh && !o.isInstancedMesh && o.geometry.attributes.color && !o.material.transparent) body.push(o.geometry); });
    hues[team] = hueOf(body).hue;
  }
  measured[type] = {
    draws: alpha.stats.draws, hue: [+hues.alpha.toFixed(1), +hues.bravo.toFixed(1)], box,
    wheel: wheels.length ? wheels[0].radius : null, anchors: anchors.hash, muzzle: tips,
  };
  check(() => assert.ok(hueDelta(hues.alpha, hues.bravo) >= HUE_SEPARATION, `${type} WEST ${hues.alpha.toFixed(0)} vs EAST ${hues.bravo.toFixed(0)} deg`));
  for (const team of ['alpha', 'bravo']) check(() => assert.equal(models[team].stats.draws, models.alpha.stats.draws, `${type} ${team} draws as WEST`));
  for (const wheel of wheels) check(() => assert.ok(wheel.offset <= WHEEL_CENTRE, `${type} ${wheel.name} centred on its pivot (${(wheel.offset * 1000).toFixed(2)} mm off)`));
  if (printPins || !pin) return;
  check(() => assert.equal(alpha.stats.draws, pin.draws, `${type} draws ${alpha.stats.draws} vs base ${pin.draws}`));
  ['alpha', 'bravo'].forEach((team, i) => check(() => assert.ok(hueDelta(hues[team], pin.hue[i]) <= HUE_TOLERANCE,
    `${type} ${team} hue ${hues[team].toFixed(1)} vs base ${pin.hue[i]} (+-${HUE_TOLERANCE})`)));
  const axes = ['minX', 'minY', 'minZ', 'maxX', 'maxY', 'maxZ'];
  box.forEach((value, i) => {
    const growth = i < 3 ? pin.box[i] - value : value - pin.box[i];
    check(() => assert.ok(growth <= BOX_GROWTH + 1e-6, `${type} hull ${axes[i]} ${value} vs base ${pin.box[i]} (grows ${(growth * 100).toFixed(1)} cm)`));
  });
  check(() => assert.equal(wheels.length ? wheels[0].radius != null : false, pin.wheel != null, `${type} instanced wheels as base`));
  // Ground contact: the design radius +-1 cm; today's voxel roadwheel (0.35 m bounds on a 0.33 m
  // design) is accepted as it is.
  const design = WHEEL_DESIGN[type];
  for (const wheel of wheels) check(() => assert.ok(Math.abs(wheel.radius - design) <= WHEEL_TOLERANCE + 1e-6 || Math.abs(wheel.radius - pin.wheel) <= WHEEL_TOLERANCE + 1e-6,
    `${type} ${wheel.name} radius ${wheel.radius} vs design ${design} (base ${pin.wheel})`));
  check(() => assert.equal(anchors.hash, pin.anchors, `${type} seat, mount and emitter anchors moved:\n  ${anchors.lines.join('\n  ')}`));
  for (const [key, base] of Object.entries(pin.muzzle || {})) {
    if (base == null) continue;
    const tip = tips[key];
    check(() => assert.ok(tip != null && Math.abs(tip) <= Math.max(MUZZLE_TIP, Math.abs(base)) + 1e-6, `${type} ${key} barrel tip ${tip} m from the muzzle (base ${base})`));
  }
}

const summary = [];
for (const type of VEHICLE_TYPE_IDS) {
  const def = vehicleDef(type);
  const models = {};
  for (const team of ['alpha', 'bravo']) {
    const model = VEHICLE_MODEL_FACTORIES[type]({ team });
    models[team] = model;
    const { draws, triangles } = model.stats;
    check(() => assert.ok(draws <= 10, `${type} ${team}: ${draws} draws`));
    check(() => assert.ok(triangles <= 12000, `${type} ${team}: ${triangles} triangles`));
    // Draws counted by the kit match what three would actually submit (a
    // two-sided surface's front-face pass rides with its back-face draw).
    let meshes = 0;
    model.group.traverse(object => { if (object.isMesh && !object.userData.frontFaces) meshes++; });
    check(() => assert.equal(meshes, draws, `${type} draw count matches the scene graph`));
    // One class material per hull (glass and rotor blur aside); instanced
    // parts draw its twin, so neither material switches instancing per draw.
    const lit = new Set(), instanced = new Set();
    model.group.traverse(object => { if (object.isMesh && object.material.vertexColors && !object.material.transparent) (object.isInstancedMesh ? instanced : lit).add(object.material); });
    check(() => assert.equal(lit.size, 1, `${type} uses one lit voxel material`));
    const [hullMaterial] = lit;
    check(() => assert.deepEqual([...instanced], instanced.size ? [instancedVehicleMaterial(hullMaterial)] : [], `${type} instanced parts share one twin`));
    for (const twin of instanced) {
      check(() => assert.notEqual(twin, hullMaterial));
      check(() => assert.equal(twin.userData.vehicleState, hullMaterial.userData.vehicleState, `${type} twin shares the hull state`));
      check(() => assert.equal(twin.customProgramCacheKey(), hullMaterial.customProgramCacheKey(), `${type} twin keeps the class key`));
      check(() => assert.equal(twin.onBeforeCompile, hullMaterial.onBeforeCompile, `${type} twin keeps the patches`));
    }
    // Two-sided glass and blur: the material draws back faces, a child the front faces right after.
    model.group.traverse(object => {
      if (!object.isMesh || !object.material.transparent || object.userData.frontFaces) return;
      check(() => assert.notEqual(object.material.side, THREE.DoubleSide, `${type} ${object.name} never flips sides per draw`));
      const front = object.children.find(child => child.userData.frontFaces);
      check(() => assert.ok(front && object.material.side === THREE.BackSide && front.material.side === THREE.FrontSide, `${type} ${object.name} front pass`));
      check(() => assert.ok(front.geometry === object.geometry && front.renderOrder === object.renderOrder && front.id > object.id));
      check(() => assert.ok(front.material.transparent && front.material.depthWrite === object.material.depthWrite && front.material.fog === object.material.fog));
      // The front pass follows the opacity written to the material (rotor spin, glass seen from inside).
      const opacity = object.material.opacity;
      object.material.opacity = 0.123;
      front.material.onBeforeRender();
      check(() => assert.equal(front.material.opacity, 0.123, `${type} ${object.name} front opacity follows`));
      object.material.opacity = opacity;
      front.material.onBeforeRender();
    });
    // Contract mounts: every id has a yaw node, a pitch node and a muzzle.
    const order = vehicleMountOrder(type);
    check(() => assert.deepEqual(Object.keys(model.mounts).sort(), [...order].sort(), `${type} mount keys`));
    for (const key of order) {
      const rig = model.mounts[key];
      check(() => assert.ok(rig.yawNode?.isObject3D && rig.pitchNode?.isObject3D && rig.muzzle?.isObject3D, `${type} ${key} rig`));
      check(() => assert.ok(rig.pitchNode === rig.yawNode || isDescendant(rig.pitchNode, rig.yawNode), `${type} ${key} pitch rides yaw`));
    }
    // Seat anchors within 0.15 m of the shared seat hips.
    model.group.updateMatrixWorld(true);
    const seats = vehicleSeats(type);
    check(() => assert.deepEqual(Object.keys(model.seatAnchors), seats.map(seat => seat.id)));
    const row = { type, x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0, turretYaw: 0, turretPitch: 0 };
    for (const seat of seats) {
      const anchor = model.seatAnchors[seat.id].getWorldPosition(new THREE.Vector3()).toArray();
      const pose = vehicleSeatPose(row, seat.id);
      check(() => near(anchor, [pose.x, pose.y, pose.z], 0.15, `${type} ${seat.id} seat anchor`));
      check(() => near(anchor, seat.position, 0.15, `${type} ${seat.id} hip`));
    }
    if (type === 'tank') check(() => assert.equal(model.seatAnchors.commander.parent, model.turret, 'commander rides the turret ring'));
    // Emitters the FX layer relies on.
    check(() => assert.ok(model.emitters.lights.length >= 3, `${type} has light sprites`));
    check(() => assert.ok(model.emitters.fire?.length >= 1 && model.emitters.cookoff?.length >= 1));
    check(() => assert.ok(Array.isArray(model.contacts) && model.contacts.length >= 2, `${type} contact blobs per wheel or track pair`));
    if (def.countermeasure === 'flares') check(() => assert.ok(model.emitters.flares.length >= 2));
    if (def.countermeasure === 'smoke') check(() => assert.equal(model.emitters.smoke.length, 2, 'tank smoke banks'));
    // Team stripe or roundel present in the vertex colours.
    const teamColor = new THREE.Color().setHex(TEAM_SCHEMES[team].roundel);
    let found = false;
    model.group.traverse(object => {
      const c = object.geometry?.attributes?.color;
      if (!c || found) return;
      for (let i = 0; i < c.count && !found; i++) {
        if (Math.abs(c.getX(i) / Math.max(1e-3, c.getY(i)) - teamColor.r / Math.max(1e-3, teamColor.g)) < 0.05 && c.getZ(i) > 0) found = true;
      }
    });
    check(() => assert.ok(found, `${type} ${team} carries its roundel colour`));
    // Wreck geometry drops the break-away tags; fragments come out posed.
    const sources = model.fragmentSources();
    check(() => assert.ok(sources.length >= 2, `${type} has break-away chunks`));
    const pieces = createVehicleFragments(model, { maxPieces: 64 });
    check(() => assert.equal(pieces.length, sources.length));
    const expectedOrder = sources.map((source, index) => ({ source, index }))
      .sort((a, b) => b.source.priority - a.source.priority || a.index - b.index).map(entry => entry.source.tag);
    check(() => assert.deepEqual(pieces.map(piece => piece.name), expectedOrder, 'highest priority first'));
    check(() => assert.ok(pieces.every(piece => piece.object.material === fragmentMaterial())));
    const capped = createVehicleFragments(model, { maxPieces: 2 });
    check(() => assert.equal(capped.length, 2));
    let intactTriangles = 0, wreckTriangles = 0;
    model.group.traverse(o => { if (o.isMesh && o.visible && o.geometry.userData.vehicleVoxel && !o.isInstancedMesh) intactTriangles += o.geometry.userData.triangles; });
    model.setWreck(true);
    model.group.traverse(o => { if (o.isMesh && o.visible && o.geometry.userData.vehicleVoxel && !o.isInstancedMesh) wreckTriangles += o.geometry.userData.triangles; });
    check(() => assert.ok(wreckTriangles < intactTriangles, `${type} wreck loses its break-away parts`));
    model.setWreck(false);
    let restored = 0;
    model.group.traverse(o => { if (o.isMesh && o.visible && o.geometry.userData.vehicleVoxel && !o.isInstancedMesh) restored += o.geometry.userData.triangles; });
    check(() => assert.equal(restored, intactTriangles, 'respawn restores the cached intact geometry'));
    if (team === 'alpha') summary.push(`${type} ${draws}d/${triangles}t`);
  }
  // Camo hue (area-weighted), draws, bounds, wheels, anchors and muzzle tips against today's hull.
  checkPins(type, models);
}

// Deployables built with the same kit (mortar, FPV drone): budgets and the same pins.
for (const type of ['mortar', 'fpv']) {
  const make = VEHICLE_MODEL_FACTORIES[type];
  check(() => assert.equal(typeof make, 'function', `${type} model factory`));
  const models = { alpha: make({ team: 'alpha' }), bravo: make({ team: 'bravo' }) };
  for (const team of ['alpha', 'bravo']) {
    const { draws, triangles } = models[team].stats;
    check(() => assert.ok(draws <= 10, `${type} ${team}: ${draws} draws`));
    check(() => assert.ok(triangles <= 12000, `${type} ${team}: ${triangles} triangles`));
  }
  summary.push(`${type} ${models.alpha.stats.draws}d/${models.alpha.stats.triangles}t`);
  checkPins(type, models);
}

if (printPins) {
  const body = Object.entries(measured).map(([type, pin]) => `  ${type}: ${JSON.stringify(pin).replace(/"([a-z_]+)":/gi, '$1: ').replace(/,(?=[a-z_"])/gi, ', ')},`);
  console.log(`  // PINS-BEGIN (generated by --print-pins on veh-base)\n${body.join('\n')}\n  // PINS-END`);
}

function isDescendant(node, ancestor) {
  for (let p = node.parent; p; p = p.parent) if (p === ancestor) return true;
  return false;
}

// --- Rendered muzzles agree with the server's mountPose ---------------------------------
const view = new VehicleView();
const rows = VEHICLE_TYPE_IDS.map((type, i) => {
  const order = vehicleMountOrder(type), def = vehicleDef(type);
  const yaw = 0.6 + i * 0.3;
  return { id: `${type}-1`, type, team: i % 2 ? 'bravo' : 'alpha', x: i * 20, y: 12, z: -5, yaw, pitch: 0, roll: 0, hp: def.hp,
    turretYaw: yaw + 0.8, turretPitch: 0.1,
    mounts: order.map((key, index) => {
      const mount = def.mounts[key.split(':')[1]];
      const centre = mount.yawLimit ? mount.yawLimit[0] : 0;
      return [yaw + centre + 0.3 - index * 0.1, 0.12, 1, 0, 0];
    }) };
});
view.sync(rows, [], null);
view.update(1 / 60, null);
for (const row of rows) {
  const def = vehicleDef(row.type);
  for (const key of vehicleMountOrder(row.type)) {
    const [seatId, mountId] = key.split(':');
    const sides = def.mounts[mountId].sides?.length || 1;
    for (let side = 0; side < sides; side++) {
      const rendered = view.mountWorldPose(row.id, key, { side });
      const server = mountPose(row, seatId, mountId, { side });
      check(() => near(rendered.origin, server.origin, 0.15, `${row.type} ${key}#${side} muzzle`));
      if (!def.mounts[mountId].fixed) check(() => assert.ok(rendered.dir.reduce((s, v, i) => s + v * server.dir[i], 0) > 0.995, `${row.type} ${key} barrel direction`));
    }
  }
}
view.dispose();

console.log(`Vehicle models: ${checks} checks passed (${summary.join(', ')}).`);
