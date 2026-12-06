// Less-blocky vehicles, kit and profile (plan K1): round primitives are closed and outward-wound,
// they merge into the part's geometry with its tags (wreck drops them, a fragment carries and
// recentres them), the geometry profile keys every cache (two profiles in one process never mix,
// LOW scales segments, kill switches fall back to the voxels), and `vehgeo=0` gives today's mesh.
// With a clean base tree (argv[2], VEH_BASE or ../veh-base) every Conquest type and team under
// `vehgeo=0` must hash identically to it (intact, wreck and every fragment).
// Usage: node tools/vehicle-round-test.mjs [baseRoot]
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { VoxelPart } from '../public/js/vehicles/voxel-model/dsl.js';
import { RoundSet } from '../public/js/vehicles/voxel-model/round.js';
import { partGeometry, isPartGeometryCached, vehicleGeometryCacheSize } from '../public/js/vehicles/voxel-model/assemble.js';
import {
  setVehicleGeometryProfile, setVehicleGeometryOverride, resetVehicleGeometryProfile, vehicleGeometryProfile, vehicleGeometryKey,
  parseVehicleGeometryOverride, LOW_SEGMENT_FACTOR,
} from '../public/js/vehicles/voxel-model/geometry-profile.js';
import { createPaletteResolver } from '../public/js/vehicles/voxel-model/material.js';
import { blueprintCount } from '../public/js/vehicles/models/common.js';
import { dishWheelProfile, wheelProfile, roadWheel, sprocket, rotorBlade, pod, lamp, whip, barrel } from '../public/js/vehicles/models/round-parts.js';

// Crew avatars draw a name label on a canvas: stub only that.
globalThis.document ??= { createElement: () => ({ getContext: () => new Proxy({}, { get: (o, k) => o[k] ?? (() => {}) }) }) };

const ROOT = fileURLToPath(new URL('..', import.meta.url));
let checks = 0;
const check = (label, fn) => { try { fn(); checks++; } catch (error) { console.error(`FAILED: ${label}`); throw error; } };

// --- geometry helpers ---------------------------------------------------------------
/** Closed (every welded edge used once in each direction), outward (positive volume, normals agree). */
function shellReport(arrays) {
  const pos = arrays.positions, idx = arrays.indices, nrm = arrays.normals;
  const ids = new Map(), weld = i => {
    const key = `${Math.round(pos[i * 3] * 1e4)},${Math.round(pos[i * 3 + 1] * 1e4)},${Math.round(pos[i * 3 + 2] * 1e4)}`;
    if (!ids.has(key)) ids.set(key, ids.size);
    return ids.get(key);
  };
  const edges = new Map();
  let volume = 0, disagree = 0;
  for (let t = 0; t < idx.length; t += 3) {
    const v = [idx[t], idx[t + 1], idx[t + 2]], w = v.map(weld);
    for (let e = 0; e < 3; e++) {
      const a = w[e], b = w[(e + 1) % 3];
      if (a === b) continue;
      edges.set(`${a},${b}`, (edges.get(`${a},${b}`) || 0) + 1);
    }
    const p = v.map(i => [pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]]);
    const e1 = p[1].map((x, k) => x - p[0][k]), e2 = p[2].map((x, k) => x - p[0][k]);
    const g = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
    volume += (p[0][0] * (p[1][1] * p[2][2] - p[1][2] * p[2][1]) - p[0][1] * (p[1][0] * p[2][2] - p[1][2] * p[2][0]) + p[0][2] * (p[1][0] * p[2][1] - p[1][1] * p[2][0])) / 6;
    const s = [0, 1, 2].map(k => nrm[v[0] * 3 + k] + nrm[v[1] * 3 + k] + nrm[v[2] * 3 + k]);
    if (g[0] * s[0] + g[1] * s[1] + g[2] * s[2] <= 0) disagree++;
  }
  let open = 0, doubled = 0;
  for (const [key, count] of edges) {
    const [a, b] = key.split(',');
    if (count > 1) doubled++;
    if ((edges.get(`${b},${a}`) || 0) !== count) open++;
  }
  return { open, doubled, volume, disagree, triangles: idx.length / 3 };
}

const flatResolve = (() => {
  const entries = new Map();
  return name => {
    if (!entries.has(name)) entries.set(name, Object.freeze({ color: [0.5, 0.5, 0.5], rough: 0.8, metal: 0, emissive: 0, glass: name === 'glass' }));
    return entries.get(name);
  };
})();

const single = (kind, spec) => new RoundSet()[kind](spec).mesh(flatResolve, {}).opaque;
const assertShell = (label, arrays, { volume = null } = {}) => check(label, () => {
  const r = shellReport(arrays);
  assert.equal(r.open, 0, 'open edges'); assert.equal(r.doubled, 0, 'edges used twice in one direction');
  assert.equal(r.disagree, 0, 'triangles wound against their normals');
  assert.ok(r.volume > 0, `volume ${r.volume} must be positive (outward)`);
  if (volume) assert.ok(Math.abs(r.volume - volume[0]) <= volume[1], `volume ${r.volume.toFixed(5)} vs ${volume[0].toFixed(5)}`);
});

// --- primitives: closed and outward -------------------------------------------------
resetVehicleGeometryProfile({ keepOverride: false });
assertShell('lathe (capsule)', single('lathe', { at: [0, 1, 0], axis: 'z', seg: 12, material: 'gunmetal', profile: [[0, 0], [0, 0.1], [0.5, 0.1], [0.55, 0.05], [0.55, 0]] }));
assertShell('lathe dir -1 along y', single('lathe', { at: [0.3, 0, 0], axis: 'y', dir: -1, seg: 9, material: 'gunmetal', profile: [[0, 0], [0, 0.2], [0.3, 0.15], [0.3, 0]] }));
assertShell('torus', single('torus', { at: [0, 0, 0], axis: 'x', R: 0.4, r: 0.08, seg: 16, tube: 8, material: 'rubber' }), { volume: [2 * Math.PI ** 2 * 0.4 * 0.08 ** 2, 2 * Math.PI ** 2 * 0.4 * 0.08 ** 2 * 0.15] });
assertShell('sphere', single('sphere', { at: [0, 2, 0], r: 0.3, seg: 16, rings: 10, material: 'dark' }), { volume: [4 / 3 * Math.PI * 0.027, 4 / 3 * Math.PI * 0.027 * 0.15] });
assertShell('tube with bend and taper', single('tube', { points: [[0, 0, 0], [0, 1, 0], [1, 1, 0.2]], r: [0.05, 0.03], seg: 8, bend: 0.2, material: 'steel' }));
assertShell('sweep round with bends', single('sweep', { points: [[-0.9, 1.2, 0.5], [-0.9, 1.96, 0.5], [0.9, 1.96, 0.5], [0.9, 1.2, 0.5]], round: true, w: 0.08, sides: 8, bend: 0.12, material: 'gunmetal' }));
assertShell('sweep rounded rect with across', single('sweep', { points: [[-0.92, 1.4, -0.5], [-0.92, 2.14, -0.5], [0.92, 2.14, -0.5], [0.92, 1.4, -0.5]], w: 0.09, h: 0.08, r: 0.025, bend: 0.1, across: [0, 0, 1], material: 'paint' }));
assertShell('bevelled box', single('box', { min: [-0.3, 0, -1], max: [0.3, 0.4, 1], bevel: 0.05, axis: 'z', material: 'panel' }), { volume: [0.6 * 0.4 * 2 - 0.02, 0.02] });
assertShell('plain box', single('box', { min: [0, 0, 0], max: [1, 1, 1], bevel: 0, material: 'panel' }), { volume: [1, 1e-6] });
assertShell('prism blade', single('prism', { axis: 'x', polygon: [[1, -0.18], [1.024, -0.15], [1.032, -0.06], [1.02, 0.08], [1.004, 0.18], [0.996, 0.18], [0.988, 0.08], [0.978, -0.06], [0.982, -0.15]], range: [0.4, 3], bevel: 0.01, material: 'rotor' }));
for (const [label, profile] of [['wheelProfile', wheelProfile({ radius: 0.45, width: 0.36 })], ['twin wheelProfile', wheelProfile({ radius: 0.33, width: 0.4, groove: 0.1 })], ['dishWheelProfile', dishWheelProfile({ radius: 0.448, width: 0.4 })]]) {
  assertShell(label, single('lathe', { at: [1, 0.45, -1.6], axis: 'x', seg: 18, material: 'rubber', profile }));
}
{
  const set = new RoundSet();
  roadWheel(set, [0, 0, 0]); sprocket(set, [1.3, 0.5, 2.3], { teeth: 10 }); lamp(set, [0, 1, -2]); whip(set, [0, 2, 1], 1.4);
  barrel(set, [0, 2, -1.5], [[0, 0.15], [0.3, 0.15], [0.32, 0.12], [3, 0.1]]); pod(set, [1.2, 1.4, -0.6]);
  rotorBlade(set, [0, 3, 0], { axis: 'x', sign: 1, tip: 5 }); rotorBlade(set, [0, 3, 0], { axis: 'z', sign: -1, tip: 5 });
  // Every helper item is its own closed shell, except open-backed lathes (rocket noses sit in their pod):
  // those are only checked for winding.
  set.items.forEach((item, i) => {
    const arrays = new RoundSet().add(item.kind, item).mesh(flatResolve).opaque;
    if (item.profile && (item.profile[0][1] > 0 || item.profile.at(-1)[1] > 0)) check(`helper item ${i} winding`, () => assert.equal(shellReport(arrays).disagree, 0));
    else assertShell(`helper item ${i} (${item.kind})`, arrays);
  });
}
check('disc faces its normal', () => {
  const arrays = single('disc', { at: [0, 0, -1], normal: [0, 0, -1], r: 0.1, seg: 12, material: 'head' });
  for (let i = 2; i < arrays.normals.length; i += 3) assert.equal(arrays.normals[i], -1);
  assert.equal(shellReport(arrays).disagree, 0);
});

// --- fixture part: tags, wreck, fragment recentre, profile ------------------------
const TYPE = 'roundfixture';
const fixture = () => {
  const part = new VoxelPart('fixture-turret', { pivot: [0, 1.8, 0], grid: [0, 0, 0] });
  part.box([-0.6, 1.6, -0.6], [0.6, 2.2, 0.6], 'panel');
  part.box([-0.2, 2.2, -0.2], [0.2, 2.4, 0.2], 'panel', { tag: 'lid' });
  part.rounds.lathe({ at: [0, 2.0, -0.6], axis: 'z', dir: -1, seg: 12, tag: 'gun', material: 'gunmetal', profile: [[0, 0], [0, 0.12], [2.4, 0.08], [2.4, 0]] });
  part.rounds.sweep({ points: [[-0.5, 2.2, 0.5], [-0.5, 2.6, 0.5], [0.5, 2.6, 0.5], [0.5, 2.2, 0.5]], round: true, w: 0.05, bend: 0.1, material: 'steel' });
  part.rounds.box({ min: [0.3, 2.2, -0.4], max: [0.5, 2.4, -0.1], bevel: 0.03, material: 'panel', tag: 'lid' });
  return part;
};
const part = fixture();
check('part.tags lists round tags', () => assert.deepEqual(part.tags().sort(), ['gun', 'lid']));
check('part.skin(mode) sets the skin spec; part.skin(box) still paints', () => {
  const p = new VoxelPart('skin-api').box([0, 0, 0], [0.6, 0.6, 0.6], 'paint');
  assert.equal(p.skin('smooth', { sigma: 1.2 }), p);
  assert.equal(p.userData.skin.mode, 'smooth'); assert.equal(p.userData.skin.sigma, 1.2);
  p.skin('bevel'); assert.equal(p.userData.skin.mode, 'bevel');
  p.skin(false); assert.equal(p.userData.skin, null);
  p.skin([0, 0.4, 0], [0.6, 0.6, 0.6], 'recog', { normal: [0, 1, 0] });
  assert.equal([...p.voxels()].filter(v => v[3] === 'recog').length, 9);
});

const tris = geometry => geometry?.userData.triangles || 0;
setVehicleGeometryOverride(null);
setVehicleGeometryProfile({ round: true, roundDetail: 'full', skin: true, types: {} });
const intact = partGeometry(TYPE, 'alpha', part, 'intact');
check('voxels and rounds merge into one opaque geometry', () => {
  const voxelOnly = new VoxelPart('fixture-voxels', { pivot: part.pivot }); for (const [x, y, z, m, t] of part.voxels()) voxelOnly.setCell(x, y, z, m, t);
  const roundTris = part.round.mesh(createPaletteResolver('alpha', 5)).opaque.indices.length / 3;
  assert.equal(tris(intact.opaque), tris(partGeometry(TYPE, 'alpha', voxelOnly, 'intact').opaque) + roundTris);
  for (const name of ['position', 'normal', 'color', 'aPal', 'aLip', 'aEdge']) assert.ok(intact.opaque.attributes[name], `attribute ${name}`);
  assert.equal(intact.opaque.userData.cached, true);
});
check('wreck drops every tagged round item, keeps the untagged sweep', () => {
  const wreck = partGeometry(TYPE, 'alpha', part, 'wreck');
  const resolve = createPaletteResolver('alpha', 5);
  const untagged = part.round.mesh(resolve, { include: tag => !tag }).opaque.indices.length / 3;
  const voxelWreck = new VoxelPart('fixture-wreck', { pivot: part.pivot }); for (const [x, y, z, m, t] of part.voxels()) if (!t) voxelWreck.setCell(x, y, z, m);
  assert.equal(tris(wreck.opaque), tris(partGeometry(TYPE, 'alpha', voxelWreck, 'intact').opaque) + untagged);
});
check('a fragment carries its round items and recentres on everything its tag owns', () => {
  for (const tag of ['gun', 'lid']) {
    const frag = partGeometry(TYPE, 'alpha', part, `frag:${tag}`);
    frag.opaque.computeBoundingBox();
    const box = frag.opaque.boundingBox;
    for (const k of ['x', 'y', 'z']) assert.ok(Math.abs(box.min[k] + box.max[k]) < 1e-5, `${tag} centred on ${k}`);
    // Expected centre: union of the tag's voxel cells and its round vertices, in hull metres.
    const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
    for (const [x, y, z, , t] of part.voxels()) if (t === tag) [x, y, z].forEach((c, i) => { min[i] = Math.min(min[i], c * 0.2); max[i] = Math.max(max[i], (c + 1) * 0.2); });
    const rounds = part.round.mesh(createPaletteResolver('alpha', 5), { include: t => t === tag }).opaque.positions;
    for (let i = 0; i < rounds.length; i++) { min[i % 3] = Math.min(min[i % 3], rounds[i]); max[i % 3] = Math.max(max[i % 3], rounds[i]); }
    const centre = min.map((v, i) => (v + max[i]) / 2);
    assert.ok(frag.center.every((v, i) => Math.abs(v - centre[i]) < 1e-5), `${tag} centre ${frag.center} vs ${centre}`);
  }
});
check('LOW scales the round segments; the cache keys apart', () => {
  setVehicleGeometryProfile({ roundDetail: 'low' });
  assert.equal(vehicleGeometryKey(TYPE), 'rls');
  assert.equal(isPartGeometryCached(TYPE, 'alpha', part, 'intact'), false, 'LOW is a different cache entry');
  const low = partGeometry(TYPE, 'alpha', part, 'intact');
  assert.notEqual(low, intact);
  const lathe = s => new RoundSet().lathe({ at: [0, 0, 0], seg: 20, material: 'x', profile: [[0, 0], [0, 1], [1, 1], [1, 0]] }).mesh(flatResolve, { segmentFactor: s }).opaque.indices.length / 3;
  assert.equal(lathe(LOW_SEGMENT_FACTOR), lathe(1) * LOW_SEGMENT_FACTOR);
  assert.ok(tris(low.opaque) < tris(intact.opaque));
  setVehicleGeometryProfile({ roundDetail: 'full' });
  assert.equal(partGeometry(TYPE, 'alpha', part, 'intact'), intact, 'back to the cached full entry');
});
check('kill switch and vehgeo=0 mesh only the voxels', () => {
  const voxelOnly = new VoxelPart('fixture-turret', { pivot: part.pivot }); for (const [x, y, z, m, t] of part.voxels()) voxelOnly.setCell(x, y, z, m, t);
  setVehicleGeometryProfile({ types: { [TYPE]: false } });
  assert.equal(vehicleGeometryKey(TYPE), 'v0'); assert.equal(vehicleGeometryKey('jeep'), 'rfs');
  const off = partGeometry(TYPE, 'alpha', part, 'intact');
  assert.equal(tris(off.opaque), tris(partGeometry(`${TYPE}-plain`, 'alpha', voxelOnly, 'intact').opaque));
  setVehicleGeometryProfile({ types: { [TYPE]: { skin: false } } });
  assert.equal(vehicleGeometryKey(TYPE), 'rf');
  setVehicleGeometryProfile({ types: {} });
  setVehicleGeometryOverride('0');
  assert.equal(vehicleGeometryKey(TYPE), 'v0');
  assert.equal(partGeometry(TYPE, 'alpha', part, 'intact'), off, 'vehgeo=0 shares the voxel-only entry');
  setVehicleGeometryOverride('round'); assert.equal(vehicleGeometryKey(TYPE), 'rf');
  setVehicleGeometryOverride(null); assert.equal(vehicleGeometryKey(TYPE), 'rfs');
  assert.deepEqual(parseVehicleGeometryOverride('full'), { round: true, skin: true });
  assert.equal(parseVehicleGeometryOverride('bogus'), null);
  assert.equal(vehicleGeometryProfile().segmentFactor, 1);
});

check('the skin reaches the mesher only when the profile allows it', () => {
  const hull = new VoxelPart('skin-hull').box([-0.8, 0, -1.2], [0.8, 0.8, 1.2], 'paint').skin('smooth');
  const skinned = partGeometry(TYPE, 'alpha', hull, 'intact');
  setVehicleGeometryOverride('round');
  const plain = partGeometry(TYPE, 'alpha', hull, 'intact');
  setVehicleGeometryOverride(null);
  assert.notEqual(plain, skinned);
  assert.equal(plain.opaque.userData.skin, undefined, 'no skin without the profile');
  // Until the skin package lands the mesher may ignore the spec; once it does, the mode is recorded.
  if (skinned.opaque.userData.skin !== undefined) assert.equal(skinned.opaque.userData.skin, 'smooth');
});

// --- every Conquest type: both profiles in one process, vehgeo=0 equals the base ----
const TYPES = ['jeep', 'jeep_at', 'tank', 'aa', 'artillery', 'helicopter', 'transport', 'plane', 'boat', 'mortar', 'fpv'];
const TEAMS = ['alpha', 'bravo'];
async function factories(root) {
  const m = file => import(pathToFileURL(path.join(root, 'public/js/vehicles/models', file)).href);
  const [jeep, tank, aa, artillery, helicopter, transport, plane, mortar, fpv, boat] = await Promise.all(
    ['jeep', 'tank', 'aa', 'artillery', 'helicopter', 'transport', 'plane', 'mortar', 'fpv', 'boat'].map(name => m(`${name}.js`)));
  return {
    jeep: jeep.makeJeepModel, jeep_at: jeep.makeAtJeepModel, tank: tank.makeTankModel, aa: aa.makeAaModel, artillery: artillery.makeArtilleryModel,
    helicopter: helicopter.makeHelicopterModel, transport: transport.makeTransportModel, plane: plane.makePlaneModel, boat: boat.makeBoatModel,
    mortar: mortar.makeMortarModel, fpv: fpv.makeFpvModel,
  };
}
const feed = (hash, array) => { if (array) hash.update(Buffer.from(array.buffer, array.byteOffset, array.byteLength)); };
function hashGeometry(hash, geometry) {
  if (!geometry) { hash.update('-'); return; }
  for (const name of ['position', 'normal', 'color', 'aPal', 'aLip', 'aEdge']) feed(hash, geometry.attributes[name]?.array);
  feed(hash, geometry.index?.array);
}
/** Hash of a model's intact meshes and node transforms, its wreck and every fragment. */
function hashModel(model) {
  const hash = createHash('sha1');
  const walk = () => model.group.traverse(object => {
    hash.update(object.name || '?');
    feed(hash, new Float64Array([...object.position.toArray(), ...object.quaternion.toArray(), ...object.scale.toArray()]));
    if (object.isMesh) { hash.update(object.visible ? 'v' : 'h'); hashGeometry(hash, object.geometry); }
    if (object.isInstancedMesh) feed(hash, object.instanceMatrix.array);
  });
  walk();
  model.setWreck(true); walk(); model.setWreck(false);
  for (const source of model.fragmentSources()) {
    const fragment = model.fragmentGeometry(source);
    hash.update(source.tag); hashGeometry(hash, fragment.opaque); hashGeometry(hash, fragment.glass);
    if (fragment.center) feed(hash, new Float64Array(fragment.center));
  }
  return { hash: hash.digest('hex'), triangles: model.stats.triangles, draws: model.stats.draws };
}
// Cached part geometry only (rotor blur discs are owned per hull).
const meshesOf = model => { const out = []; model.group.traverse(o => { if (o.isMesh && o.geometry.userData.cached) out.push(o.geometry); }); return out; };

const own = await factories(ROOT);
const build = () => Object.fromEntries(TYPES.flatMap(type => TEAMS.map(team => { const model = own[type]({ team }); return [`${type}|${team}`, { model, ...hashModel(model) }]; })));

setVehicleGeometryOverride('0');
const blueprintsBefore = blueprintCount();
const v0 = build();
const v0Blueprints = blueprintCount() - blueprintsBefore;
setVehicleGeometryOverride('full');
const full = build();
setVehicleGeometryOverride('0');
const v0again = build();
check('two profiles in one process do not mix', () => {
  assert.equal(v0Blueprints, TYPES.length, 'one blueprint per type under vehgeo=0');
  assert.equal(blueprintCount() - blueprintsBefore, TYPES.length * 2, 'the full profile authored its own blueprints');
  for (const key of Object.keys(v0)) {
    assert.equal(v0again[key].hash, v0[key].hash, `${key}: vehgeo=0 rebuilt after the full profile`);
    const a = meshesOf(v0[key].model), b = meshesOf(v0again[key].model), f = meshesOf(full[key].model);
    assert.ok(a.every((g, i) => g === b[i]), `${key}: vehgeo=0 geometry comes from its own cache entries`);
    assert.ok(!f.some(g => a.includes(g)), `${key}: the full profile shares no geometry with vehgeo=0`);
  }
  assert.ok(vehicleGeometryCacheSize() > 0);
});

const base = process.argv[2] || process.env.VEH_BASE || path.join(ROOT, '..', 'veh-base');
if (existsSync(path.join(base, 'public/js/vehicles/models/jeep.js')) && path.resolve(base) !== path.resolve(ROOT)) {
  // The base tree has no profile module: its models are today's voxels by construction.
  const theirs = await factories(base);
  const rows = [];
  for (const type of TYPES) for (const team of TEAMS) {
    const ref = hashModel(theirs[type]({ team }));
    const mine = v0[`${type}|${team}`];
    rows.push(`${type.padEnd(10)} ${team.padEnd(5)} tris ${String(ref.triangles).padStart(5)} draws ${ref.draws}  ${mine.hash === ref.hash ? 'same' : 'DIFFERENT'}`);
    check(`${type} ${team} vehgeo=0 equals base`, () => {
      assert.equal(mine.triangles, ref.triangles); assert.equal(mine.draws, ref.draws);
      assert.equal(mine.hash, ref.hash, 'vertex hash (intact, wreck, fragments)');
    });
  }
  console.log(`vehgeo=0 vs ${base}:\n  ${rows.join('\n  ')}`);
} else {
  console.log(`vehicle-round-test: no base tree at ${base}; skipped the vehgeo=0 hash comparison`);
}
for (const type of TYPES) console.log(`  ${type.padEnd(10)} full profile alpha: ${full[`${type}|alpha`].triangles} tris, ${full[`${type}|alpha`].draws} draws`);
resetVehicleGeometryProfile();
console.log(`vehicle-round-test: ${checks} checks passed`);
