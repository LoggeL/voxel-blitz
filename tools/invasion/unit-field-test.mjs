#!/usr/bin/env node
/**
 * The Iron Choir on the GPU (public/js/invasion/units/field.js): one draw per type and level of detail, nothing sent for what lies
 * still, hit points that do not depend on how often a unit is posed, and coarse copies that keep the shape.
 */
import assert from 'node:assert/strict';
import * as THREE from '../../public/js/vendor/three.module.js';
import { UNIT_STATE, encodeUnit } from '../../shared/invasion/wire.js';
import { unitCode, unitDef } from '../../shared/invasion/units/index.js';
import { UNIT_MODELS } from '../../public/js/invasion/units/models/index.js';
import { UnitView, UnitType, Poser } from '../../public/js/invasion/units/view.js';

const TYPES = ['acolyte', 'hound', 'stilt', 'warden'], FAR = 120;
const row = (n, id, x, z, extra = {}) => encodeUnit({ id: `choir:${n}`, code: unitCode(id), x, y: 10, z, yaw: 0, state: UNIT_STATE.MOVE, hp: 1, maxHp: 1, parts: 0, aimYaw: 0, aimPitch: 0, ...extra });
const camera = new THREE.PerspectiveCamera(75, 16 / 9, 0.1, 400);
camera.position.set(0, 12, 30);
camera.lookAt(0, 11, 0);
camera.updateMatrixWorld();

// A renderer that has the palette on the GPU already and counts what else is sent.
let sent = 0;
const live = { __webglTexture: {}, __version: 0 };
const gl = { TEXTURE_2D: 1, texSubImage2D: (a, b, x, y, w, h) => { sent += w * h * 16; }, pixelStorei() {} };
const renderer = { properties: { get: () => live }, state: { bindTexture() {} }, getContext: () => gl };

const view = new UnitView({ groundAt: () => 10 });
let clock = 1000;
const rows = () => TYPES.flatMap((id, i) => [0, 1, 2].map(k => row(i * 3 + k + 1, id, i * 5 - 7, -k * 4 + (clock - 1000) / 1000)));
const frame = (dt = 1 / 60, alive = true) => {
  if (alive) view.ingest({ t: clock, rows: rows() });
  const stats = view.update(dt, { serverTime: clock, camera });
  live.__version = view.field.texture.version;
  sent = 0;
  view.field.flush(renderer);
  clock += dt * 1000;
  return stats;
};

let stats = frame();
assert.ok(stats.draws <= TYPES.length * 2, `${stats.draws} draws: one per type and level of detail, not per part`);
for (let i = 0; i < 20; i++) stats = frame();
assert.ok(sent > 0 && sent < 40_000, `${sent} bytes for twelve walking units`);

// A far unit is posed a few times a second and carried along in between; what can be aimed at follows the server.
{
  const far = new UnitView({ groundAt: () => 10 }), type = new UnitType(unitDef('stilt'), UNIT_MODELS.stilt, far.material, new THREE.Group()), poser = new Poser();
  let t = 5000, worst = 0;
  for (let i = 0; i < 90; i++) {
    far.ingest({ t, rows: [row(1, 'stilt', 0, -FAR + (t - 5000) / 1000 * 1.5, { state: UNIT_STATE.IDLE })] });
    far.update(1 / 60, { serverTime: t, camera });
    const unit = far.get(1), [aim] = far.aimTargets();
    // The spawn-in is over: until then the drawn body is a little smaller.
    if (i > 50) {
      assert.ok(Math.hypot(aim.x - unit.x, aim.z - unit.z) < 1e-6, 'the aim target is the presented unit');
      type.evaluate(poser, far._input(unit, t, 0), (t / 1000) % 3600, unit.x, unit.y, unit.z, unit.yaw, unit.scale);
      const gun = type.index.get('gun'), want = new THREE.Vector3(...type.parts[gun].pivot).applyMatrix4(type.world[gun]);
      const p = far.partPoint(1, 'gun', [...type.parts[gun].pivot]);
      worst = Math.max(worst, Math.hypot(p[0] - want.x, p[1] - want.y, p[2] - want.z));
    }
    t += 1000 / 60;
  }
  assert.ok(worst < 0.1, `a muzzle ${FAR} m away is off by ${worst.toFixed(3)} m`);
  far.dispose();
}

// Killed: the wrecks settle, move into parked blocks, and from then on a frame sends nothing.
for (let n = 1; n <= TYPES.length * 3; n++) {
  const id = TYPES[Math.floor((n - 1) / 3)], unit = view.get(n);
  view.death(n, unitCode(id), unit.x, 10, unit.z, 0, { dir: 1, cause: 'bullet', over: 0.2, zone: null });
}
for (let i = 0; i < 60 * 22; i++) { view.ingest({ t: clock, rows: [] }); stats = frame(1 / 60, false); }
assert.ok(stats.wrecks + stats.scrap > 0, 'something is left of them');
assert.equal(view.deaths.rigid.awake.length, 0, 'and lies still');
assert.equal(sent, 0, 'a field of wrecks sends nothing');
assert.ok(stats.draws > 0, 'but is drawn');

// The coarse copies: far fewer triangles, the same outline.
for (const id of TYPES) {
  const { lods } = view.types.get(id).pack, position = view.types.get(id).pack.attributes.position.array, index = view.types.get(id).pack.index.array;
  const box = ({ start, count }) => {
    const out = new THREE.Box3(), v = new THREE.Vector3();
    for (let i = start; i < start + count; i++) out.expandByPoint(v.fromArray(position, index[i] * 3));
    return out;
  };
  const whole = box(lods[0].all);
  lods.forEach((lod, k) => {
    assert.ok(lod.scrap.count <= lod.all.count && lod.shadow.count <= lod.all.count, `${id}: ranges of copy ${k}`);
    if (!k) return;
    assert.ok(lod.all.count < lods[k - 1].all.count, `${id}: copy ${k} is lighter`);
    const b = box(lod.all), off = Math.max(b.min.distanceTo(whole.min), b.max.distanceTo(whole.max)), cell = [0, 0.05, 0.11, 0.24][k];
    assert.ok(off < cell * 1.6, `${id}: copy ${k} is off by ${off.toFixed(3)} m`);
  });
}
view.dispose();
console.log('invasion unit field: ok');
process.exit(0);
