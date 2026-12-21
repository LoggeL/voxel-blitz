#!/usr/bin/env node
// How the Iron Choir comes apart, Node only: which death a kill leads to, where the body goes, that parts come to
// rest on the ground they lie on (and fall when it is gone), battle damage steps, scrap and shard caps, the ration
// of fireballs and the server's death tail. How it looks: capture-unit.mjs --death.
//   node tools/invasion/deaths-test.mjs
import assert from 'node:assert/strict';
import * as THREE from '../../public/js/vendor/three.module.js';
import { UNIT_STATE, encodeUnit } from '../../shared/invasion/wire.js';
import { unitCode, unitDef } from '../../shared/invasion/units/index.js';
import { UnitView } from '../../public/js/invasion/units/view.js';
import { SCRAP_CAP, deathStyle } from '../../public/js/invasion/units/deaths.js';
import { BATTLE, SHED } from '../../public/js/invasion/units/battle-damage.js';
import { Shards, SHARD_CAP } from '../../public/js/invasion/fx/shards.js';
import { createDeathFx } from '../../public/js/invasion/fx/death-fx.js';
import { deathImpact } from '../../server/modes/conquest/invasion/units/impact.js';

// The parts fly at random; the same throws every run.
let seed = 7;
Math.random = () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

let checks = 0;
const eq = (actual, expected, message) => { assert.deepEqual(actual, expected, message); checks++; };
const ok = (value, message) => { assert.ok(value, message); checks++; };
const finite = matrix => matrix.elements.every(Number.isFinite);

const camera = new THREE.PerspectiveCamera(75, 16 / 9, 0.1, 400);
camera.position.set(0, 16, 45);
camera.lookAt(0, 10, 0);
camera.updateMatrixWorld();

// --- which death ---------------------------------------------------------------------------------------------
const how = (id, cause, over, opts) => deathStyle(unitDef(id), { cause, over }, opts);
eq([how('acolyte', 'bullet', 0.1), how('acolyte', 'bullet', 0.8), how('acolyte', 'blast', 0.3), how('acolyte', 'fire', 0.1), how('acolyte', 'crush', 0)],
  ['ragdoll', 'burst', 'burst', 'ragdoll', 'crush'], 'a small unit folds, bursts or is flattened by cause and overkill');
eq([how('acolyte', 'bullet', 0.2, { weak: true }), how('moth', 'bullet', 0.1, { air: 8 })], ['burst', 'pose'], 'an opened core bursts; a flyer falls out of the air first');
eq([how('sexton', 'bullet', 0.2), how('sexton', 'blast', 1), how('cathedral', 'blast', 3)], ['pose', 'burst', 'pose'], 'a big one goes down in stages unless hit far too hard, a boss always');
eq(deathStyle(unitDef('acolyte'), null), 'pose', 'without a cause (power-down) nothing is thrown');

// --- a small world: ground at 10, a wall at x >= 6, a hole that can be dug --------------------------------------
let dug = false;
const groundAt = (x, y, z) => (dug ? 6 : x >= 6 && y >= 9 ? 14 : 10);
const row = (n, id, x, z, extra = {}) => encodeUnit({ id: `choir:${n}`, code: unitCode(id), x, y: 10, z, yaw: 0, state: UNIT_STATE.MOVE, hp: 1, maxHp: 1, parts: 0, aimYaw: 0, aimPitch: 0, ...extra });
let clock = 1000;
const stage = (ids, { speed = 0, hp = 1, x0 = 0 } = {}) => {
  const view = new UnitView({ groundAt });
  for (let k = 0; k < 8; k++) {
    clock += 50;
    view.ingest({ t: clock, rows: ids.map((id, i) => row(i + 1, id, x0 + (i % 8) * 4 - (ids.length > 1 ? 14 : 0), Math.floor(i / 8) * 6 + speed * k * 0.05, { hp })) });
    view.update(0.05, { serverTime: clock, camera });
  }
  view.clockAt = clock;
  return view;
};
const run = (view, seconds, dt = 1 / 30) => { let stats; for (let t = 0; t < seconds; t += dt) stats = view.update(dt, { serverTime: clock += dt * 1000, camera }); return stats; };
const kill = (view, n, impact) => { const u = view.get(n); view.death(n, u.code, u.x, u.y, u.z, 0, impact); return u; };
const mean = (parts, key) => parts.reduce((sum, b) => sum + b[key], 0) / parts.length;

{ // The blow gives the direction: dir 0 pushes towards -Z, a quarter turn towards -X.
  for (const [dir, key, sign] of [[0, 'z', -1], [Math.PI / 2, 'x', -1], [Math.PI, 'z', 1]]) {
    const view = stage(['acolyte']);
    kill(view, 1, { dir, cause: 'bullet', over: 0.2, zone: null });
    const wreck = view.wrecks[0], from = mean(wreck.parts, key);
    eq([wreck.how, view.dying.size], ['ragdoll', 0], 'a shot acolyte folds at once');
    run(view, 1.5);
    ok((mean(wreck.parts, key) - from) * sign > 0.4, `and goes along the shot (${key} ${(mean(wreck.parts, key) - from).toFixed(2)})`);
    ok(mean(wreck.parts, 'y') < 10.8, 'down on the ground');
    run(view, 4);
    ok(wreck.parts.every(b => finite(b.matrix) && b.y > 9.8 && b.y < 11.2), 'every part lies on it');
    ok(wreck.parts.filter(b => b.rest).length >= wreck.parts.length * 0.8, 'and is at rest');
    view.dispose();
  }
}
{ // A running unit tumbles on.
  const drift = speed => {
    const view = stage(['scythe'], { speed });
    kill(view, 1, { dir: null, cause: 'bullet', over: 0.1, zone: null });
    const from = mean(view.wrecks[0].parts, 'z');
    run(view, 1);
    const way = mean(view.wrecks[0].parts, 'z') - from;
    view.dispose();
    return way;
  };
  const still = drift(0), running = drift(6);
  ok(running > still + 1, `it keeps its speed (${still.toFixed(2)} m standing, ${running.toFixed(2)} m running)`);
}
{ // A burst flies apart, stops at the wall and falls into a hole dug under it.
  const view = stage(['warden'], { x0: 3.5 });
  kill(view, 1, { dir: -Math.PI / 2, cause: 'blast', over: 1, zone: null });
  const wreck = view.wrecks[0];
  eq(wreck.how, 'burst', 'overkill bursts');
  run(view, 0.4);
  const spreadOf = Math.max(...wreck.parts.map(b => b.x)) - Math.min(...wreck.parts.map(b => b.x));
  ok(spreadOf > 1.2, `the parts part (${spreadOf.toFixed(2)} m)`);
  run(view, 5);
  ok(wreck.parts.every(b => b.x < 6.6 || b.y > 13.5), `none goes through the wall (${Math.max(...wreck.parts.map(b => b.x)).toFixed(2)})`);
  dug = true;
  run(view, 6);
  ok(wreck.parts.every(b => b.y < 7.8), `no part hangs in the air when the ground is gone (${Math.max(...wreck.parts.map(b => b.y)).toFixed(2)})`);
  dug = false;
  view.dispose();
}
{ // Crushed flat; burnt; a limb that comes off.
  const view = stage(['acolyte', 'acolyte', 'acolyte']);
  kill(view, 1, { dir: 0, cause: 'crush', over: 0, zone: null });
  kill(view, 2, { dir: 0, cause: 'fire', over: 0, zone: null });
  const head = kill(view, 3, { dir: 0, cause: 'bullet', over: 0.1, zone: 'head' });
  const [crush, fire, shot] = view.wrecks;
  eq([crush.how, fire.how, shot.how], ['crush', 'ragdoll', 'ragdoll'], 'by cause');
  ok(fire.soot > shot.soot, 'fire leaves charcoal');
  const limb = head.fate.limb;
  ok(limb >= 0, 'a headshot takes the head');
  const headBody = shot.parts.find(b => b.i === limb), trunk = shot.parts.find(b => b.i === head.type.trunk);
  const gap = () => Math.hypot(headBody.x - trunk.x, headBody.y - trunk.y, headBody.z - trunk.z), whole = gap();
  run(view, 1.2);
  ok(gap() > whole + 0.5, `which leaves the body (${whole.toFixed(2)} -> ${gap().toFixed(2)} m)`);
  ok(Math.max(...crush.parts.map(b => b.matrix.elements[13])) < 10.6, 'the crushed one is flat');
  view.dispose();
}

// --- battle damage while alive -------------------------------------------------------------------------------
{
  const view = stage(['sexton']), unit = view.get(1), def = unit.def, plates = [];
  view.fx = { plate: (u, hole, step) => plates.push(step), death() {}, stage() {}, end() {}, bounce() {}, trail() {}, flame() {} };
  const hit = (share, at = 0.6) => view.hit('choir:1', { kind: 'hit', victim: 'choir:1', dmg: def.hp * share, vx: unit.x, vy: unit.y + def.height * at, vz: unit.z + def.radius });
  const to = hp => { clock += 50; view.ingest({ t: clock, rows: [row(1, 'sexton', 0, 0, { hp })] }); clock += 200; run(view, 0.3); };
  hit(0.05); to(0.95);
  const light = unit.marks?.length ?? 0;
  ok(light >= 1 && !plates.length, 'a hit leaves a hole, no plate yet');
  // Shots on one spot widen its hole, so these land up and down the body.
  for (const [hp, at] of [[0.6, 0.85], [0.4, 0.3], [0.15, 0.1]]) { hit(0.2, at); to(hp); }
  eq(plates.length >= BATTLE.thresholds.length, true, `plates fly at every threshold (${plates})`);
  ok(unit.marks.length > light && unit.marks.length <= BATTLE.marks.heavy && view.stats.marks >= 1, `the holes add up, bounded, and are drawn at 45 m (${view.stats.marks} of ${unit.marks.length})`);
  view.dispose();
}
for (const [id, names] of Object.entries(SHED)) {
  const view = stage([id]);
  ok(names.some(name => view.get(1).type.index.has(name)), `${id}: the model still has a part that can fall off (${names})`);
  view.dispose();
}
{ // The soot patch hooks into the shader text of kit.js: it must still find it.
  const view = new UnitView({ groundAt }), shader = { uniforms: {}, vertexShader: THREE.ShaderLib.standard.vertexShader, fragmentShader: THREE.ShaderLib.standard.fragmentShader };
  view.material.onBeforeCompile(shader);
  ok(shader.fragmentShader.includes('unitSoot( vUnitLocal, unitScorch )'), 'soot comes in patches');
  ok(shader.fragmentShader.includes('unitBurn * mix('), 'and a cold wreck crumbles without a white-hot edge');
  view.dispose();
}

// --- what stays ----------------------------------------------------------------------------------------------
{
  const view = stage(['sexton', 'acolyte', 'hound', 'warden']);
  for (let n = 1; n <= 4; n++) kill(view, n, { dir: 0, cause: 'bullet', over: 0.1, zone: null });
  let stats = run(view, 30, 0.05);
  eq([stats.wrecks, stats.dying], [0, 0], 'the wrecks are over');
  const of = id => view.scrap.filter(b => b.type.def.id === id).length;
  ok(of('sexton') >= 2 && of('sexton') <= 4 && of('acolyte') >= 1 && of('acolyte') <= 2 && of('hound') >= 1 && of('warden') >= 1 && of('warden') <= 3, 'every class leaves its few pieces');
  const lie = view.scrap.map(b => b.matrix.elements.slice());
  run(view, 3);
  eq(view.scrap.map(b => b.matrix.elements.slice()), lie, 'which lie still');
  view.dispose();

  const many = new UnitView({ groundAt });
  for (let wave = 0; wave < 5; wave++) {
    clock += 100;
    many.ingest({ t: clock, rows: Array.from({ length: 24 }, (_, i) => row(wave * 24 + i + 1, 'sexton', (i % 8) * 4 - 26, Math.floor(i / 8) * 6)) });
    many.update(0.05, { serverTime: clock, camera });
    for (let i = 1; i <= 24; i++) kill(many, wave * 24 + i, { dir: 0, cause: 'bullet', over: 0.1, zone: null });
    run(many, 18, 0.1);
  }
  eq(many.scrap.length, SCRAP_CAP, 'the field holds SCRAP_CAP pieces, oldest out');
  ok(many.scrap.every(b => finite(b.matrix)), 'with finite transforms');
  many.clear();
  eq(many.scrap.length, 0, 'a restart clears the field');
  many.dispose();
}
{
  let floor = 10;
  const root = new THREE.Group(), shards = new Shards(root, () => floor);
  for (let i = 0; i < 90; i++) shards.burst(0, 12, 0, { count: 8 });
  ok(shards.count <= SHARD_CAP, 'shards are bounded');
  for (let i = 0; i < 300; i++) shards.update(1 / 30);
  eq(shards.moving.length, 0, 'they come to rest');
  floor = 6;
  for (let i = 0; i < 400; i++) shards.update(1 / 30);
  ok(shards.sets.every(set => set.items.every(it => it.y < 6.5)), 'and follow the ground into a crater');
  shards.dispose();
}
{ // Forty deaths in one frame: a few fireballs, no white-out.
  let fireballs = 0;
  const fx = { explosion: () => fireballs++, sparks() {}, emit() {}, shakeAt() {} }, sink = createDeathFx({ camera }, fx, null);
  for (let i = 0; i < 40; i++) { sink.blast(i, 10, 0, 2); if (i % 4 === 3) sink.update(0.03); }
  ok(fireballs >= 1 && fireballs <= 5, `fireballs are rationed (${fireballs} of 40)`);
}

// --- server: the death tail ----------------------------------------------------------------------------------
{
  const u = { x: 0, y: 10, z: 0 }, attacker = { x: 0, y: 10, z: 10 };
  eq(deathImpact(u, { attacker, zone: 'head', over: 0.333 }), [0, 'bullet', 0.33, 'head'], 'a shot from +Z pushes to -Z and names the zone');
  eq(deathImpact(u, { attacker, zone: 'body', over: 9, explosive: true, point: { x: 5, y: 10, z: 0 } }), [64, 'blast', 4, ''], 'a blast pushes away from where it went off');
  eq(deathImpact(u, undefined), [-1, 'bullet', 0, ''], 'nothing known');
}

console.log(`invasion deaths: ${checks} checks passed`);
