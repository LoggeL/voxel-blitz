#!/usr/bin/env node
// Invasion client core, Node only: every unit model builds within budget, poses in every state and fits
// its hit zones; UnitView interpolation, culling and wrecks; fx routing; names, hit feedback, aim assist.
import assert from 'node:assert/strict';
import * as THREE from '../../public/js/vendor/three.module.js';
import { UNIT_STATE, encodeUnit } from '../../shared/invasion/wire.js';
import { UNIT_DEFS, UNIT_IDS, unitCode, unitDef } from '../../shared/invasion/units/index.js';
import { kit, createUnitMaterial } from '../../public/js/invasion/units/kit.js';
import { UNIT_MODELS } from '../../public/js/invasion/units/models/index.js';
import { UnitView, UnitType, Poser } from '../../public/js/invasion/units/view.js';
import { stepMotion } from '../../public/js/invasion/units/motion.js';
import { create as createRouter } from '../../public/js/invasion/fx/router.js';
import { createInvasionClient } from '../../public/js/invasion/index.js';
import { unitDisplayName } from '../../public/js/invasion/unit-names.js';
import { killerCard } from '../../public/js/ui/conquest-hud-state.js';
import { aimAssistStrength } from '../../public/js/player/aim-assist.js';
import { CombatFeedback } from '../../public/js/combat/feedback.js';
import { reportModel } from '../../public/js/invasion/report/model.js';

const started = performance.now();
const errors = [];
const realError = console.error;
console.error = (...args) => { errors.push(args.map(String).join(' ')); };

// ---- models -----------------------------------------------------------------------------------------
// `--only <id>` checks one model and stops.
const onlyAt = process.argv.indexOf('--only');
const ONLY = onlyAt >= 0 ? process.argv[onlyAt + 1] : null;
if (ONLY && !UNIT_IDS.includes(ONLY)) throw new Error(`unknown unit ${ONLY}`);
assert.equal(UNIT_IDS.length, 32);
for (const id of UNIT_IDS) assert.ok((await import('../../public/js/invasion/hud/enemies.js')).CONTACT_INFO[id]?.tip, `${id}: the NEW CONTACT card has a tip`);
assert.deepEqual(Object.keys(UNIT_MODELS).sort(), [...UNIT_IDS].sort(), 'one model per unit def');
const { material } = createUnitMaterial();
const poser = new Poser();
const problems = [];
for (const id of ONLY ? [ONLY] : UNIT_IDS) {
  const def = unitDef(id), model = UNIT_MODELS[id];
  assert.equal(model.id, id);
  const group = new THREE.Group();
  const type = new UnitType(def, model, material, group);
  // The modular heavies carry each breakable part (tracks, sponsons, cannons) as a part of its own.
  const budget = { cathedral: 40, basilica: 24, refectory: 24, evensong: 24, plowshare: 24, abbot: 21, organist: 18, cantor: 18, deacon: 18, templar: 18 }[id] ?? 16;
  if (type.parts.length > budget) problems.push(`${id}: ${type.parts.length} parts (budget ${budget})`);
  let triangles = 0, weakVertices = [];
  for (const part of type.parts) {
    for (const name of ['position', 'normal', 'color', 'surf']) assert.ok(part.geometry.getAttribute(name), `${id}.${part.name} has ${name}`);
    const position = part.geometry.getAttribute('position'), surf = part.geometry.getAttribute('surf');
    assert.ok(position.array.every(Number.isFinite), `${id}.${part.name} has finite vertices`);
    triangles += part.geometry.index.count / 3;
    for (let i = 0; i < position.count; i++) {
      if (surf.getW(i) > 1.5 && surf.getW(i) < 2.5) weakVertices.push([position.getX(i), position.getY(i), position.getZ(i)]);
    }
  }
  if (triangles > (['cathedral', 'basilica', 'refectory', 'evensong'].includes(id) ? 40000 : 12000)) problems.push(`${id}: ${triangles} triangles`);

  // Bounds against the zones: same height, every zone holds model volume, weak zones hold core material.
  const bounds = type.bounds, top = Math.max(...def.zones.map(z => z.max[1]));
  if (bounds.max.y < top * 0.85 || bounds.max.y > top * 1.15 + 0.15) problems.push(`${id}: model top ${bounds.max.y.toFixed(2)} vs zones ${top}`);
  if (bounds.min.y < -0.3) problems.push(`${id}: model reaches ${bounds.min.y.toFixed(2)} below its origin`);
  for (const zone of def.zones) {
    const box = new THREE.Box3(new THREE.Vector3(...zone.min), new THREE.Vector3(...zone.max));
    if (!type.parts.some(part => part.geometry.boundingBox.intersectsBox(box))) problems.push(`${id}: nothing drawn in zone ${zone.id}`);
    if (zone.weak) {
      const near = box.clone().expandByScalar(0.3);
      if (!weakVertices.some(p => near.containsPoint(new THREE.Vector3(...p)))) problems.push(`${id}: no core material in weak zone ${zone.id}`);
    }
  }
  const zones = new THREE.Box3();
  for (const zone of def.zones) zones.expandByPoint(new THREE.Vector3(...zone.min)).expandByPoint(new THREE.Vector3(...zone.max));
  for (const axis of ['x', 'z']) {
    const model_ = bounds.max[axis] - bounds.min[axis], zone = zones.max[axis] - zones.min[axis];
    if (model_ < zone * 0.6 || model_ > zone * 1.3 + 2.5) problems.push(`${id}: ${axis} extent ${model_.toFixed(2)} vs zones ${zone.toFixed(2)}`);
  }

  // Every state with every combination of destroyed parts poses to finite matrices: alone, and with the motion layer on
  // top while the unit moves, turns, is shot from the side and is blown up.
  const all = [...type.zoneBits.values()].reduce((mask, bit) => mask | 1 << bit, 0);
  const masks = [0];
  // Thirteen modules would be 8192 combinations: every module alone, and a stride through the rest.
  const stride = type.zoneBits.size > 10 ? 97 : 1;
  for (let mask = all, k = 0; mask; mask = (mask - 1) & all) if (k++ % stride === 0 || (mask & (mask - 1)) === 0) masks.push(mask);
  const states = Object.values(UNIT_STATE), sound = () => {
    for (let i = 0; i < type.parts.length; i++) for (const v of type.world[i].elements) if (!Number.isFinite(v)) return false;
    return true;
  };
  poses: for (const mask of masks) {
    const lost = zoneId => { const bit = type.zoneBits.get(zoneId); return bit !== undefined && (mask >> bit & 1) === 1; };
    const still = {
      speed: def.speed, vy: 0.5, aimYaw: 0.6, aimPitch: -0.3, hp: 0.5, parts: mask, seed: 0.37, yaw: 1.2, x: 3, y: 4, z: 5, age: 3, dist: 20,
      def, n: 7, id: 'choir:7', lost,
    };
    const unit = { type, seed: 0.37, scale: 1.3, mot: null, hitDir: 0.4, impact: { dir: 2, cause: 'blast', over: 3 } };
    const live = { ...still, age: 0, data: {} };
    let clock = 5;
    for (const state of states) {
      for (const stateTime of [0, 0.3, 2.5]) {
        const u = { ...still, state, stateTime, walk: stateTime * def.speed, shotTime: stateTime, hitTime: stateTime, data: {} };
        type.evaluate(poser, u, 12.5 + stateTime, u.x, u.y, u.z, u.yaw);
        if (type.poseFailed || !sound()) { problems.push(`${id}: bad pose in state ${state}, parts ${mask}`); break poses; }
      }
      for (let i = 0; i < 5; i++) {
        const dt = i ? 0.05 : 0.016;
        clock += dt;
        Object.assign(live, { state, stateTime: i * 0.05, shotTime: i * 0.05, hitTime: i * 0.05, age: live.age + dt, yaw: live.yaw + 1.5 * dt,
          x: live.x - 0.7 * def.speed * dt, z: live.z + 0.7 * def.speed * dt, walk: live.walk + def.speed * dt || 0, vy: i === 2 ? -9 : 0 });
        stepMotion(unit, live, dt);
        type.evaluate(poser, live, clock, live.x, live.y, live.z, live.yaw, unit.scale);
        if (type.poseFailed || !sound()) { problems.push(`${id}: bad motion in state ${state}, parts ${mask}`); break poses; }
      }
    }
  }
  assert.equal(typeof model.custom, 'function');
  model.custom('unknown-event', [], {});
  type.dispose();
}
assert.deepEqual(problems, [], `model problems:\n${problems.join('\n')}\n${errors.join('\n')}`);
if (ONLY) {
  console.error = realError;
  console.log(`invasion client: model ${ONLY} ok`);
  process.exit(0);
}

// ---- UnitView ---------------------------------------------------------------------------------------
const row = (n, id, x, z, extra = {}) => encodeUnit({ id: `choir:${n}`, code: unitCode(id), x, y: 10, z, yaw: 0, state: UNIT_STATE.MOVE, hp: 1, maxHp: 1, parts: 0, aimYaw: 0, aimPitch: 0, ...extra });
const view = new UnitView({ groundAt: () => 10 });
const camera = new THREE.PerspectiveCamera(75, 16 / 9, 0.1, 400);
camera.position.set(0, 14, 40);
camera.lookAt(0, 12, 0);
camera.updateMatrixWorld();
view.ingest({ t: 1000, rows: [row(1, 'stilt', 0, 0), row(2, 'acolyte', 4, 0)] });
view.update(0.016, { serverTime: 1000, camera });
view.ingest({ t: 1100, rows: [row(1, 'stilt', 2, 0, { state: UNIT_STATE.ATTACK }), row(2, 'acolyte', 4, 0)] });
let stats = view.update(0.016, { serverTime: 1050, camera });
assert.equal(stats.units, 2);
assert.equal(stats.visible, 2);
const allParts = UNIT_MODELS.stilt.build(kit).parts.length + UNIT_MODELS.acolyte.build(kit).parts.length;
assert.ok(stats.draws <= allParts && stats.draws >= allParts - 8, 'at most one draw per part per type (poses may hide parts)');
assert.ok(Math.abs(view.get(1).x - 1) < 0.07, 'position interpolates at the presented time');
assert.equal(view.get(1).state, UNIT_STATE.MOVE, 'state flips only once its row is presented');
view.update(0.016, { serverTime: 1100, camera });
assert.equal(view.get(1).state, UNIT_STATE.ATTACK);
assert.equal(view.aimTargets().length, 2);
assert.equal(unitDisplayName('choir:1'), 'STILT');
assert.ok(view.partPoint(1, 'gun', [0, 0, 0]).every(Number.isFinite));

const away = camera.clone();
away.lookAt(0, 14, 200);
away.updateMatrixWorld();
stats = view.update(0.016, { serverTime: 1100, camera: away });
assert.equal(stats.visible, 0, 'units behind the camera are culled');
assert.equal(stats.draws, 0);

assert.ok(view.death(1, unitCode('stilt'), 2, 10, 0, 0));
assert.equal(view.get(1), null);
assert.equal(view.death(1, unitCode('stilt'), 2, 10, 0, 0), null, 'a death plays once');
view.ingest({ t: 1200, rows: [row(1, 'stilt', 2, 0, { state: UNIT_STATE.DYING }), row(2, 'acolyte', 4, 0)] });
assert.equal(view.get(1), null, 'late rows do not resurrect a dead unit');
stats = view.update(0.05, { serverTime: 1200, camera });
assert.equal(stats.wrecks, 0, 'a dead unit plays its DYING pose before it breaks apart');
assert.equal(stats.dying, 1);
assert.ok(view.partPoint(1, 'gun', [0, 0, 0]).every(Number.isFinite), 'death effects can still find its parts');
view.ingest({ t: 1300, rows: [] });
view.update(0.016, { serverTime: 1250, camera });
assert.ok(view.get(2), 'a unit missing from a newer snapshot stays until that time is presented');
stats = view.update(0.016, { serverTime: 1300, camera });
assert.equal(view.get(2), null);
assert.equal(stats.wrecks, 1, 'a despawn without a death fx fades out');
for (let i = 0; i < 25; i++) stats = view.update(0.1, { serverTime: 1300, camera });
assert.deepEqual([stats.dying, stats.wrecks], [0, 1], 'the death ends in a wreck');
for (let i = 0; i < 220; i++) stats = view.update(0.1, { serverTime: 1300 + i * 100, camera });
assert.equal(stats.wrecks, 0, 'wrecks expire');

// Deaths: per-unit duration in the DYING pose, a fall for units killed in the air, no replay after a crash.
{
  const v = new UnitView({ groundAt: () => 10 });
  const frames = (n, at) => { for (let i = 0; i < n; i++) v.update(0.1, { serverTime: at }); };
  const model = UNIT_MODELS.cathedral, pose = model.pose, seen = [];
  model.pose = (p, u, t) => { seen.push([u.state, u.stateTime]); pose.call(model, p, u, t); };
  v.ingest({ t: 1000, rows: [row(1, 'cathedral', 0, 0), row(2, 'moth', 9, 0, { y: 20 })] });
  frames(1, 1000);
  v.death(1, unitCode('cathedral'), 0, 10, 0, 0);
  v.death(2, unitCode('moth'), 9, 20, 0, 0);
  seen.length = 0;
  frames(6, 1000);
  assert.ok(seen.length && seen.every(([state]) => state === UNIT_STATE.DYING) && seen.at(-1)[1] > 0.5, 'the pose runs on the death clock');
  const moth = v.dying.get(2);
  assert.ok(moth.y < 19.5 && moth.y > 10, 'a flyer falls while it spins');
  frames(14, 1000);
  assert.ok(!v.dying.has(2) && Math.abs(moth.y - 10) < 0.01, 'and bursts once it is on the ground');
  frames(30, 1000);
  assert.ok(v.dying.has(1), 'the cathedral collapse plays out');
  frames(15, 1000);
  assert.ok(!v.dying.has(1));
  model.pose = pose;
  v.ingest({ t: 2000, rows: [row(3, 'seraph', 0, 0, { state: UNIT_STATE.DYING })] });
  frames(1, 2000);
  frames(1, 2600);
  v.death(3, unitCode('seraph'), 0, 10, 0, 0);
  assert.ok(!v.dying.has(3), 'a unit that already played its crash breaks on impact');
  v.dispose();
}

// A destroyed zone breaks its parts off once and fires onBreak.
{
  const def = UNIT_DEFS.find(d => d.zones.some(z => z.hp));
  const zone = def.zones.find(z => z.hp), model = UNIT_MODELS[def.id], saved = model.breaks;
  const v = new UnitView();
  const type = v.typeFor(def), piece = type.parts.at(-1).name;
  model.breaks = { [zone.id]: [piece] };
  const broke = [];
  v.onBreak = (unit, id, point) => broke.push([unit.n, id, point.every(Number.isFinite)]);
  v.ingest({ t: 1000, rows: [row(7, def.id, 0, 0)] });
  v.update(0.016, { serverTime: 1000 });
  v.ingest({ t: 1100, rows: [row(7, def.id, 0, 0, { parts: 1 })] });
  v.update(0.016, { serverTime: 1100 });
  v.update(0.016, { serverTime: 1150 });
  assert.deepEqual(broke, [[7, zone.id, true]], 'onBreak fires once per destroyed zone');
  assert.ok(v.get(7).broken.has(type.parts.length - 1), 'the part stops drawing on the unit');
  assert.ok(v.wrecks.length <= 1);
  if (saved === undefined) delete model.breaks; else model.breaks = saved;
  v.dispose();
}

// CPU budget: 120 units of mixed infantry and heavies, all in view.
const mix = ['mite', 'acolyte', 'scythe', 'moth', 'hound', 'warden', 'cantor', 'stilt'];
const crowd = t => Array.from({ length: 120 }, (_, i) => row(100 + i, mix[i % mix.length], (i % 12) * 2 - 11 + (t - 30000) * 0.0005, -Math.floor(i / 12) * 2));
let t = 30000;
view.ingest({ t, rows: crowd(t) });
for (let i = 0; i < 60; i++) view.update(0.1, { serverTime: t, camera });
let spent = 0;
const frames = 120;
for (let i = 0; i < frames; i++) {
  t += 16;
  if (i % 4 === 0) view.ingest({ t: t + 100, rows: crowd(t + 100) });
  const at = performance.now();
  stats = view.update(0.016, { serverTime: t, camera });
  spent += performance.now() - at;
}
const perFrame = spent / frames;
assert.ok(stats.visible >= 100, `crowd is in view (${stats.visible})`);
assert.ok(stats.draws <= mix.length * 16, `${stats.draws} draw calls for the crowd`);
assert.ok(perFrame < 8, `unit update ${perFrame.toFixed(2)} ms/frame`);
view.dispose();

// ---- fx router --------------------------------------------------------------------------------------
const calls = [];
const units = new UnitView();
units.ingest({ t: 1000, rows: [row(5, 'censer', 0, 0)] });
units.update(0.016, { serverTime: 1000 });
const ctx = {
  root: new THREE.Group(), units, camera,
  effects: {
    tracers: { spawnTracer: (...a) => calls.push(['tracer', a]), spawnFlash: (...a) => calls.push(['flash', a]) },
    impacts: { spawnParticles: (...a) => calls.push(['particles', a]) },
    projectiles: { explosions: { spawn: (...a) => calls.push(['blast', a]) } },
  },
  particles: { emit: (...a) => { calls.push(['emit', a]); return 1; } },
  cameraShake: { add() {}, addExplosion() {} },
};
const router = createRouter(ctx);
router.onEvent(['shot', 5, 0, 12, 0, 8, 12, 0, 'bolt']);
assert.deepEqual(calls.map(c => c[0]), ['tracer', 'flash', 'particles']);
assert.ok(units.get(5).shotAt > -Infinity);
calls.length = 0;
router.onEvent(['boom', 3, 10, 3, 4, 'mortar']);
assert.equal(calls[0][0], 'blast');
router.onEvent(['telegraph', 3, 10, 3, 4, 500, 'mortar']);
const ring = ctx.root.getObjectByName('invasion-telegraphs').children[0];
assert.ok(ring.visible);
for (let i = 0; i < 8; i++) router.update(0.1);
assert.ok(!ring.visible, 'telegraph rings end after their time');
router.onEvent(['telegraph', 3, 10, 3, 4, 2000, 'shell', 7]);
router.onEvent(['tend', 8]);
assert.ok(ring.visible, 'another key leaves the ring alone');
router.onEvent(['tend', 7]);
assert.ok(!ring.visible, 'a cancelled telegraph ring ends at once');
router.onEvent(['lob', 5, 0, 12, 0, 20, 12, 0, 1000, 'mortar']);
router.onEvent(['missile', 5, 77, 0, 12, 0, 20, 12, 0, 30, 'rocket']);
const flying = () => ctx.root.getObjectByName('invasion-projectiles').children.filter(mesh => mesh.visible);
router.update(0.4);
assert.equal(flying().length, 2, 'shells and missiles are drawn in flight');
assert.ok(flying()[0].position.y > 14, 'a lob flies an arc');
router.onEvent(['mend', 77]);
assert.equal(flying().length, 1, 'a missile ends with its server charge');
for (let i = 0; i < 12; i++) router.update(0.1);
assert.equal(flying().length, 0, 'a shell ends with its flight time');
const custom = [];
const original = UNIT_MODELS.censer.custom;
UNIT_MODELS.censer.custom = (name, args, c) => custom.push([name, args, c.n, c.def.id, typeof c.fx.sparks]);
router.onEvent(['custom', 5, unitCode('censer'), 'smoke', 2, 3]);
UNIT_MODELS.censer.custom = original;
assert.deepEqual(custom, [['smoke', [2, 3], 5, 'censer', 'function']]);
calls.length = 0;
router.onEvent(['death', 5, unitCode('censer'), 0, 10, 0, 64, 0, 'bullet', 0.1, '']);
assert.equal(units.get(5), null);
assert.ok(units.dying.has(5));
assert.ok(calls.some(c => c[0] === 'particles') && calls.some(c => c[0] === 'emit'));
assert.ok(!calls.some(c => c[0] === 'blast'), 'a heavy unit does not blow up at the instant of the kill');
const blastsAt = [];
for (let i = 0; i < 40; i++) {
  const before = calls.filter(c => c[0] === 'blast').length;
  units.update(0.05, { serverTime: 1000 + i * 50 });
  router.update(0.05);
  if (calls.filter(c => c[0] === 'blast').length > before) blastsAt.push(i);
}
assert.ok(blastsAt.length >= 3 && !units.dying.size, `it goes in stages: blasts along the hull, then the final one (${blastsAt})`);
router.dispose();
units.dispose();

// ---- unit damage fx ---------------------------------------------------------------------------------
{
  const { create: createDamage, DAMAGE_FX } = await import('../../public/js/invasion/fx/unit-damage.js');
  const v = new UnitView(), kinds = [], at = [];
  const c = { units: v, camera, root: new THREE.Group(), particles: { emit: (kind, pos) => { kinds.push(kind); at.push(pos[0]); return 1; } } };
  let clock = 1000;
  const run = rows => {
    v.clear();
    v.ingest({ t: clock += 1000, rows });
    v.update(0.016, { serverTime: clock, camera });
    const module = createDamage(c);
    kinds.length = at.length = 0;
    for (let i = 0; i < 60; i++) module.update(1 / 30);
    module.dispose();
    return new Set(kinds);
  };
  assert.equal(run([row(1, 'sexton', 0, 0, { hp: 0.8 })]).size, 0, 'healthy units are clean');
  assert.deepEqual([...run([row(1, 'sexton', 0, 0, { hp: 0.4 })])], ['smoke'], 'below half health a unit trails smoke');
  const critical = run([row(1, 'sexton', 0, 0, { hp: 0.1 })]);
  assert.ok(['smoke', 'fire', 'spark'].every(kind => critical.has(kind)), 'below a quarter it also burns and spits sparks');
  assert.equal(run([row(1, 'hound', 0, 0, { hp: 0.1 })]).size, 0, 'the swarm stays clean beyond its short range');
  assert.ok(run([row(1, 'hound', 0, 20, { hp: 0.1 })]).has('fire'), 'but a near swarm unit about to die burns');
  assert.equal(run([row(1, 'sexton', 0, -300, { hp: 0.1 })]).size, 0, 'units out of range are silent');
  run([...Array.from({ length: DAMAGE_FX.maxUnits }, (_, i) => row(1 + i, 'warden', 0, 24, { hp: 0.4 })), row(99, 'warden', 40, -10, { hp: 0.4 })]);
  assert.ok(at.length && at.every(x => Math.abs(x) < 5), 'only the nearest units emit');
  v.dispose();
}

// ---- titan weight: footfall dust and shake -----------------------------------------------------------
{
  const { create: createWeight, MAX_BURSTS, MAX_TRAUMA } = await import('../../public/js/invasion/fx/titan-weight.js');
  const { CameraShake } = await import('../../public/js/engine/camera-shake.js');
  const { displaySettings } = await import('../../public/js/ui/display-settings.js');
  const emits = [], eye = { position: { x: 0, y: 2, z: 8 } };
  const c = { units: { units: new Map() }, camera: eye, cameraShake: new CameraShake(),
    particles: { emit: (kind, pos) => { emits.push([kind, ...pos]); return 1; } } };
  const module = createWeight(c);
  /** `count` units of one type walk from just before to just past their next step of leg 0. */
  const step = (id, stride, count = 1) => {
    c.units.units.clear();
    for (let n = 0; n < count; n++) {
      c.units.units.set(n, { def: unitDef(id), present: true, visible: true, state: UNIT_STATE.MOVE,
        speed: unitDef(id).speed, walk: stride * 0.95, seed: 0, x: 0, y: 0, z: 0, yaw: 0, parts: 0 });
    }
    module.update(0.016, { camera: eye });
    emits.length = 0; c.cameraShake.reset();
    for (const u of c.units.units.values()) u.walk = stride * 1.05;
    module.update(0.016, { camera: eye });
    return emits.filter(e => e[0] === 'dust');
  };
  const stilt = step('stilt', 4);
  assert.equal(stilt.length, 1, 'one foot lands, one dust burst');
  assert.ok(Math.abs(stilt[0][1] - 0.88) < 0.01 && Math.abs(stilt[0][3] + 1.36) < 0.01, 'the dust is under that foot');
  const near = c.cameraShake.trauma;
  assert.ok(near > 0.05 && near < MAX_TRAUMA, 'a footfall nearby shakes the camera');
  eye.position.z = 22;
  step('stilt', 4);
  assert.ok(c.cameraShake.trauma > 0 && c.cameraShake.trauma < near, 'less so further away');
  eye.position.z = 400;
  assert.equal(step('stilt', 4).length + c.cameraShake.trauma, 0, 'and not at all out of range');
  eye.position.z = 8;
  assert.equal(step('acolyte', 2).length + c.cameraShake.trauma, 0, 'light units have no weight');
  assert.equal(step('seraph', 2).length + c.cameraShake.trauma, 0, 'flyers have no footfalls');
  assert.equal(step('abbot', 2).length, 0);
  assert.ok(c.cameraShake.trauma > 0, 'tracked hulls rumble while they drive');
  assert.equal(step('sexton', 2.05, 120).length, MAX_BURSTS, 'bursts per frame are capped');
  assert.ok(c.cameraShake.trauma > 0 && c.cameraShake.trauma < 0.3, 'a crowd does not stack its shake');
  const was = displaySettings().reducedMotion;
  displaySettings().reducedMotion = true;
  assert.equal(step('stilt', 4).length, 1);
  assert.equal(c.cameraShake.trauma, 0, 'reduced motion keeps the dust and drops the shake');
  displaySettings().reducedMotion = was;
  module.dispose();
}

// ---- client entry -----------------------------------------------------------------------------------
const app ={ liveEffectsGroup: new THREE.Group(), camera, matchState: { conquest: { invasion: { wave: 1 } } },
  net: { presentedServerTime: () => 1000, buyWeapon: action => { calls.push(['buy', action]); return true; } } };
const client = createInvasionClient(app);
client.ingest({ units: { t: 1000, rows: [row(9, 'hound', 0, 0)] } });
client.update(0.016);
assert.ok(client.ctx.units.get(9));
client.handleEvent({ kind: 'hit', victim: 'choir:9' });
assert.ok(client.ctx.units.get(9).hitAt > -Infinity, 'hits flash the unit');
assert.equal(client.ctx.act('inv:ready'), true);
assert.equal(client.ctx.act('other'), false);
assert.equal(client.ctx.state.wave, 1);
assert.equal(client.aimTargets().length, 1);
client.dispose();
assert.equal(app.liveEffectsGroup.children.length, 0, 'dispose removes the mode root');

// ---- boss entrances ---------------------------------------------------------------------------------
{
  const { create: createBossIntro, ENTRANCES } = await import('../../public/js/invasion/fx/boss-intro.js');
  const { weatherLook } = await import('../../public/js/engine/conquest-weather-view.js');
  const look = weatherLook({ skyTop: '#445566', skyHorizon: '#667788', fog: '#556677', skyLight: '#8899aa', groundLight: '#443322', sun: '#ffddaa', ambient: 0.8, sunlight: 1.5 });
  const weatherView = { looks: [look] };
  const banners = [], emitted = [], shakes = [];
  const field = new Map();
  const bossCtx = { app: { weatherView }, units: { units: field }, announce: item => banners.push(item),
    fx: { emit: (kind, pos) => emitted.push([kind, pos]), sparks() {}, shake: amount => shakes.push(amount) } };
  const intro = createBossIntro(bossCtx);
  const frame = { state: { phase: 'assault', wave: 6 }, camera };
  const run = seconds => { for (let i = 0; i < seconds * 20; i++) intro.update(0.05, frame); };
  const put = (n, id, x) => field.set(n, { n, def: unitDef(id), x, y: 10, z: 5, state: UNIT_STATE.MOVE, present: true });
  run(3);
  assert.deepEqual([banners.length, emitted.length, shakes.length], [0, 0, 0], 'no boss, no entrance');
  put(1, 'abbot', 40);
  run(1);
  assert.deepEqual(banners.map(b => [b.title, b.detail, b.target]), [['ABBOT', 'SIEGE TANK', { x: 40, z: 5 }]], 'the callout names the boss');
  assert.ok(emitted.some(([kind, pos]) => kind === 'ember' && pos[0] === 40 && pos[2] === 5), 'embers rise at the spawn point');
  assert.ok(shakes.length && shakes.every(amount => amount > 0 && amount < 1), 'the ground shakes');
  assert.ok(weatherView.looks[0] !== look && weatherView.looks[0].sunlight < look.sunlight * 0.75, 'the light dims');
  assert.equal(look.sunlight, 1.5, 'the original look is untouched');
  run(ENTRANCES.abbot.seconds);
  assert.equal(weatherView.looks[0], look, 'the light comes back');
  put(2, 'abbot', 60);
  run(1);
  assert.equal(banners.length, 1, 'one entrance per type and match');
  put(3, 'cathedral', 80);
  run(1);
  assert.equal(banners.at(-1).title, 'CATHEDRAL');
  assert.notEqual(weatherView.looks[0], look);
  put(4, 'basilica', 90);
  run(1);
  assert.equal(banners.at(-1).title, 'BASILICA');
  intro.dispose();
  assert.equal(weatherView.looks[0], look, 'dispose gives the look back');
  const late = createBossIntro(bossCtx);
  for (let i = 0; i < 80; i++) late.update(0.05, frame);
  assert.equal(banners.length, 3, 'a boss already on the field at join gets no entrance');
  late.dispose();
}

// ---- names, hit feedback, aim assist ----------------------------------------------------------------
assert.equal(unitDisplayName('choir:999999'), 'IRON CHOIR');
assert.equal(unitDisplayName('p1'), null);
assert.equal(killerCard({ kind: 'kill', victim: 'me', killer: 'choir:9', w: 'bolt' }, 'me', []).name, 'HOUND');
const seen = [];
const trap = name => () => seen.push(name);
const feedback = Object.assign(Object.create(CombatFeedback.prototype), {
  isRunning: () => true, getMyId: () => 'me', getPlayersCache: () => [], getSelfRow: () => null,
  roster: { hit: trap('roster.hit'), death: trap('roster.death') },
  effects: { gore: trap('gore'), impact: trap('blood'), impacts: { spawnParticles: trap('sparks') } },
  sfx: { impact: kind => seen.push(`sfx:${kind}`), pain: trap('pain'), hitmark: trap('sfx.hitmark'), killConfirm() {} },
  hud: { hitmark: trap('hitmark'), killfeed() {} },
  isImpactVisible: () => true, spawnDamageNumber: trap('number'),
});
feedback.handleEvent({ kind: 'hit', victim: 'choir:9', attacker: 'me', dmg: 30, healthDamage: 30, w: 'rifle', vx: 1, vy: 2, vz: 3 });
assert.deepEqual(seen, ['sparks', 'sfx:metal', 'hitmark', 'sfx.hitmark', 'number'], 'unit hits spark, ring and mark; no body, blood or voice');
seen.length = 0;
feedback.handleEvent({ kind: 'kill', victim: 'choir:9', killer: 'me', w: 'rifle' });
assert.ok(!seen.includes('roster.death'));
assert.equal(feedback.nameOf('choir:9'), 'HOUND');
{
  // Weak points and plating (`uf` on the hit event): mark, number tone and world fx.
  const { evHit } = await import('../../server/protocol/events.js');
  const tagged = evHit('me', 'choir:9', 30, false, [1, 2, 3], { unitDamage: 90, unitFx: 'weak' });
  assert.equal(tagged.uf, 'weak');
  assert.ok(!('uf' in evHit('me', 'choir:9', 30, false, [1, 2, 3], { unitDamage: 30, unitFx: null })));
  const marks = [], tones = [];
  const shooter = Object.assign(Object.create(feedback), {
    hud: { hitmark: kind => marks.push(kind), spawnDamage: (...a) => tones.push(a[4]) },
    spawnDamageNumber: CombatFeedback.prototype.spawnDamageNumber,
    camera, viewport: { innerWidth: 800, innerHeight: 600 },
  });
  seen.length = 0;
  for (const uf of ['weak', 'armor']) shooter.handleEvent({ ...tagged, uf });
  assert.deepEqual(marks, ['armor', 'spark']);
  assert.deepEqual(tones, ['weak', 'armor']);
  assert.ok(!seen.includes('sparks'), 'tagged hits leave their sparks to fx/weakpoints.js');

  const { create } = await import('../../public/js/invasion/fx/weakpoints.js');
  const drawn = [], chained = [];
  const fx = {
    sparks: (x, y, z, count, options) => drawn.push(options.color), shards: () => drawn.push('shards'),
    emit: kind => drawn.push(kind), tracer: (from, to, style) => drawn.push(style), shakeAt() {}, registerStyle() {},
  };
  const router_ = (unit, zone) => chained.push(zone);
  const c = { THREE, fx, camera, selfId: 'me', root: new THREE.Group(), units: { onBreak: router_, get: () => null } };
  const module = create(c);
  const bursts = c.root.getObjectByName('invasion-weakpoint-bursts');
  module.onGameEvent({ kind: 'hit', victim: 'choir:9', attacker: 'me', dmg: 30, vx: 1, vy: 2, vz: 3 });
  assert.equal(drawn.length, 0, 'an untagged hit draws nothing here');
  module.onGameEvent(tagged);
  module.update(0.016);
  assert.ok(drawn.includes(0xff6a12) && drawn.includes('ember'), 'a weak point bursts orange');
  assert.ok(bursts.visible && bursts.geometry.instanceCount >= 1);
  drawn.length = 0;
  module.onGameEvent({ ...tagged, uf: 'armor' });
  assert.deepEqual(drawn, [0xaab0ba, 'ricochet', 'ricochet'], 'plating throws grey sparks and two ricochets');
  drawn.length = 0;
  module.onGameEvent({ ...tagged, uf: 'armor' });
  assert.equal(drawn.length, 0, 'pellets on one spot share their fx');
  c.units.onBreak({ n: 9, def: unitDef('stilt') }, 'kneeL', [1, 2, 3]);
  assert.deepEqual(chained, ['kneeL'], 'the router keeps its chips and smoke');
  assert.ok(drawn.includes(0xff7a1a) && drawn.includes('shards') && drawn.includes('fire'), 'a part comes off with a bigger pop');
  for (let i = 0; i < 12; i++) module.update(0.1);
  assert.ok(!bursts.visible, 'bursts end');
  module.dispose();
  assert.equal(c.units.onBreak, router_);
  assert.equal(c.root.children.length, 0);
}
const assist ={ players: [], self: { id: 'me', team: 'alpha' }, mode: 'conquest', eye: { x: 0, y: 1.2, z: 0 }, forward: { x: 0, y: 0, z: -1 }, isVisible: () => true };
assert.equal(aimAssistStrength(assist), 0);
assert.ok(aimAssistStrength({ ...assist, units: [{ x: 0, y: 0, z: -10, height: 2 }] }) > 0.8);

// ---- after-action report ----------------------------------------------------------------------------
assert.equal(reportModel(null), null);
const aar = reportModel({ survived: 7, waves: 12, kills: { cathedral: 1, mite: 1248, nosuch: 9 }, titans: 1, built: 3, lost: 2,
  best: { name: 'Ada', kills: 1, titans: 1, built: 0 } });
assert.deepEqual(aar.units.map(u => [u.id, u.count, u.titan]), [['mite', '1,248', false], ['cathedral', '1', true]], 'registry order, known types, titans marked');
assert.deepEqual(aar.stats.map(s => s.value), ['1', '3', '2', '1,249']);
assert.deepEqual([aar.wavesText, aar.best.kills, aar.best.titans, aar.best.built], ['7 / 12', '1 KILL', '1 TITAN', '0 STRUCTURES']);
assert.equal(reportModel({ waves: 12 }).best, null);

console.error = realError;
assert.deepEqual(errors, [], errors.join('\n'));
console.log(`invasion client: 18 models, view, fx router, entry and seams ok ` +
  `(120 units: ${perFrame.toFixed(2)} ms/frame CPU, ${stats.draws} draw calls; ${Math.round(performance.now() - started)} ms)`);
