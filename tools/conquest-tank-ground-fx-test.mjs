// Exercise the shared decal pool and particle dispatch with deterministic posed anchors.
import assert from 'node:assert/strict';
import * as THREE from '../public/js/vendor/three.module.js';
import { VehicleFx } from '../public/js/vehicles/vehicle-fx.js';
import { PARTICLE_CAPACITY } from '../public/js/fx/presets.js';
import { VEHICLE_STATUS } from '../shared/conquest-contract.js';
import { ASPHALT, DIRT, GRAVEL, MC_LAVA, MC_WATER, MUD } from '../shared/world/blocks.js';

const pitch = 0.43;
function rig(block = DIRT, capacity = 8192) {
  const root = new THREE.Group();
  const anchors = z => [-1.3, 1.3].map(x => {
    const node = new THREE.Object3D();
    node.position.set(x, 0.02, z);
    root.add(node);
    return node;
  });
  const row = { id: 'test', type: 'tank', x: 0, y: 10, z: 0, yaw: 0, speed: 10, hp: 1000, st: VEHICLE_STATUS.grounded };
  const model = { trackPitch: pitch, trackFront: anchors(-2.3), emitters: { tracks: anchors(2.3) } };
  const item = { id: row.id, kind: row.type, row, root, model };
  const getBlock = typeof block === 'function' ? block : (x, y, z) => y < 10 ? block : 0;
  const calls = [];
  const fx = { capacity, emit: (kind, pos, params) => calls.push({ kind, pos, ...params }), removeEmitter() {}, addEmitter() {} };
  const vehicleView = { items: new Map([[row.id, item]]) };
  const vfx = new VehicleFx({ fx, getBlock, vehicleView });
  const camera = new THREE.PerspectiveCamera();
  camera.position.set(0, 15, 5);
  function frame(z, yaw = 0, dt = 1 / 60) {
    row.z = z;
    row.yaw = yaw;
    root.position.set(row.x, row.y, row.z);
    root.rotation.y = yaw;
    vfx.update(dt, camera);
  }
  function drive(fps = 60) {
    for (let i = 0; i <= fps; i++) frame(-i * 10 / fps, 0, 1 / fps);
  }
  function matrix(i) {
    const m = new THREE.Matrix4();
    vfx.decals.mesh.getMatrixAt(i, m);
    return m.elements;
  }
  const particles = kind => calls.filter(c => c.kind === kind).reduce((sum, c) => sum + c.count, 0);
  return { vfx, decals: vfx.decals, camera, item, row, frame, drive, calls, matrix, particles };
}

const close = (actual, expected) => assert.ok(Math.abs(actual - expected) < 0.00001, actual + ' != ' + expected);
const count = 2 * Math.floor(10 / pitch);
for (const fps of [10, 30, 60, 120]) {
  const { drive, decals, vfx, calls, matrix, frame, row } = rig();
  drive(fps);
  assert.equal(decals.live, count);
  assert.equal(vfx.stats.draws, 3);
  assert.equal(decals.trackLife.array[0], 22);
  assert.deepEqual(decals.birth.updateRanges, [{ start: 0, count }], 'simulation before first render');
  const sides = [0, 0];
  for (let i = 0; i < count; i++) {
    const m = matrix(i);
    const side = m[12] > 0 ? 1 : 0;
    close(m[12], side ? 1.3 : -1.3);
    close(m[13], 10.018);
    close(m[14], 2.3 - (sides[side]++ + 0.5) * pitch);
  }
  assert.deepEqual(sides, [count / 2, count / 2]);
  const emitted = calls.length;
  assert.ok(emitted > 0);
  row.speed = 0;
  for (let i = 0; i < 80; i++) frame(-10);
  assert.equal(calls.length, emitted);
  assert.equal(decals.live, count);
  decals.update(23);
  assert.equal(decals.live, 0);
  assert.equal(vfx.tankGround.columns.size, 0);
  vfx.dispose();
  assert.equal(vfx.tankGround.columns.size, 0);
  assert.ok(decals.slots.every(s => !s));
}

{
  const { frame, row, decals, matrix, vfx, item } = rig();
  frame(0); frame(-1);
  row.speed = -4;
  frame(-0.9);
  assert.equal(decals.live, 4);
  frame(-0.4);
  close(matrix(4)[14], -0.9 - 2.3 + pitch / 2);
  assert.equal(decals.live, 6);
  frame(15); frame(16);
  row.st = 0;
  frame(17); frame(18);
  row.st = VEHICLE_STATUS.grounded;
  frame(19);
  item.pendingDestruction = true;
  frame(20);
  item.pendingDestruction = false;
  frame(21);
  item.model = { ...item.model };
  frame(22);
  assert.equal(decals.live, 6, 'no interpolation across a teleport, airborne period or replacement');
  vfx.dispose();
}

{
  const { row, frame, decals, matrix, particles, vfx } = rig(MUD);
  Object.assign(row, { speed: 0, leftTrackSpeed: -1.3, rightTrackSpeed: 1.3 });
  for (let i = 0; i <= 120; i++) frame(0, i / 60);
  assert.ok(decals.live >= 20);
  assert.ok(particles('debris') > 0);
  for (let i = 0; i < decals.live; i++) {
    const m = matrix(i);
    assert.ok(Math.abs(Math.hypot(m[12], m[14]) - Math.hypot(1.3, 2.3)) < 0.06);
  }
  vfx.dispose();
}

{
  const { row, drive, decals, matrix, vfx } = rig();
  row.rightTrackSpeed = 10;
  drive();
  assert.equal(decals.live, count / 2);
  for (let i = 0; i < decals.live; i++) close(matrix(i)[12], 1.3);
  vfx.dispose();
}

{
  const dirt = rig(), mud = rig(MUD), road = rig(ASPHALT), gravel = rig(GRAVEL), low = rig(GRAVEL, PARTICLE_CAPACITY.low);
  for (const [h, seconds] of [[dirt, 22], [mud, 26], [road, 8], [gravel, 17], [low, 17 * 0.65]]) {
    h.drive();
    close(h.decals.trackLife.array[0], seconds);
    assert.equal(h.decals.live, count);
    assert.equal(h.particles('water'), 0);
  }
  assert.ok(gravel.particles('dust') > dirt.particles('dust'));
  assert.ok(gravel.particles('dust') > low.particles('dust'));
  assert.ok(mud.particles('debris') > dirt.particles('debris'));
  assert.equal(road.particles('debris'), 0);
  for (const h of [dirt, mud, road, gravel, low]) h.vfx.dispose();
}

{
  const { drive, decals, calls, particles, vfx } = rig((x, y) => y <= 11 ? MC_WATER : 0);
  drive();
  assert.ok(particles('water') > 0);
  assert.ok(calls.every(call => call.kind === 'water' && call.pos[1] > 12));
  assert.equal(decals.live, 0);
  vfx.dispose();
}

{
  const { drive, decals, vfx, matrix } = rig();
  drive();
  const { support } = decals.slots[0];
  const [x, z] = support[0].key.split(',').map(Number);
  vfx.terrainChanged(x, 6, z);
  assert.equal(decals.live, count);
  vfx.terrainChanged(x, 9, z);
  assert.equal(decals.slots[0], null);
  assert.ok(decals.slots[1]);
  assert.ok(decals.live > 0 && decals.live < count);
  vfx.terrainChanged(Math.floor(matrix(1)[12]), 10, Math.floor(matrix(1)[14]));
  assert.equal(decals.slots[1], null);
  assert.equal(decals.flush(), true);
  assert.equal(decals.flush(), false);
  // A full ring of ordinary tyre marks must release every terrain dependency.
  const transform = new THREE.Matrix4();
  for (let i = 0; i < decals.capacity; i++) decals.add(transform, [1, 1, 1], 0.5);
  assert.equal(vfx.tankGround.columns.size, 0);
  assert.ok(decals.trackLife.array.every(t => !t));
  vfx.dispose();
}

{
  const beyond = rig(), low = rig(DIRT, PARTICLE_CAPACITY.low);
  beyond.camera.position.x = 130;
  low.camera.position.x = 70;
  const edge = rig((x, y) => y < 10 && Math.abs(x) === 1 ? DIRT : 0);
  const shaped = rig();
  shaped.vfx.getBlock.shapeAt = () => ({ code: 1 });
  for (const h of [beyond, low, edge, shaped, rig(MC_LAVA)]) {
    h.drive();
    assert.equal(h.decals.live, 0);
    assert.equal(h.calls.length, 0);
    h.vfx.dispose();
  }
}

{
  const { drive, matrix, decals, vfx } = rig();
  const field = { topY: () => 9, surfaceY: x => 10 + 0.125 * x, normalAt: () => ({ x: -0.125, y: 1, z: 0 }) };
  vfx.getBlock.groundField = () => field;
  drive();
  assert.equal(decals.live, count);
  const m = matrix(0);
  close(m[13], field.surfaceY(m[12]) + 0.018);
  close(m[1], 0.125 * m[0]);
  vfx.dispose();
}

console.log('Tank ground FX passed: pitch at 10/30/60/120 fps, turns, reversal, gaps, terrain, water, LOD, edits, pool and disposal');
