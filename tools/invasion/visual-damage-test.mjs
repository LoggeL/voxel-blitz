#!/usr/bin/env node
// Damage you can see and hits you can read, Node only: the damage stage budget, hit classification and its
// hitmarkers, boss panel model, force field zones, the scrap that stays behind a heavy wreck and the Tesla bolt
// vertex colours. What it cannot tell is how any of it looks; that is for the browser.
//   node tools/invasion/visual-damage-test.mjs
import assert from 'node:assert/strict';
import * as THREE from '../../public/js/vendor/three.module.js';
import { UNIT_STATE, encodeUnit } from '../../shared/invasion/wire.js';
import { unitCode, unitDef } from '../../shared/invasion/units/index.js';
import { HIT_MARK, UNIT_FX, hitMarkBright, isDefenceWeapon, unitHitFx } from '../../shared/invasion/hit-fx.js';
import { DAMAGE_FX, damageStage, emitStage, isSwarm, showsStumps, stumpPoints } from '../../public/js/invasion/fx/unit-damage.js';
import { bossModel, partLabel } from '../../public/js/invasion/hud/model.js';
import { fieldClosed, gatedZones } from '../../public/js/invasion/fx/forcefield.js';
import { createBolts } from '../../public/js/invasion/fx/defences.js';
import { UnitView } from '../../public/js/invasion/units/view.js';

let checks = 0;
const eq = (actual, expected, message) => { assert.deepEqual(actual, expected, message); checks++; };
const ok = (value, message) => { assert.ok(value, message); checks++; };

// --- damage stages ---------------------------------------------------------------------------------------
eq([1, 0.67, 0.66, 0.65, 0.33, 0.32, 0.12, 0.11].map(damageStage), [0, 0, 0, 1, 1, 2, 2, 3], 'stages start below 66, 33 and 12 percent');
const sexton = unitDef('sexton'), cathedral = unitDef('cathedral'), hound = unitDef('hound'), mite = unitDef('mite'), scythe = unitDef('scythe');
eq([hound, mite, unitDef('acolyte')].map(isSwarm), [true, true, true], 'hounds, mites and the acolyte horde are the swarm');
eq([sexton, cathedral, scythe].map(isSwarm), [false, false, false], 'nothing else is');
eq([20, 60, 70].map(d => emitStage(sexton, 0.5, d)), [1, 1, 0], 'a heavy unit shows stage one near, nothing far out');
eq(emitStage(sexton, 0.05, 150), 3, 'but its last stage carries as far as the particles are drawn');
eq([emitStage(cathedral, 0.5, 100), emitStage(cathedral, 0.5, 120)], [1, 0], 'a tall unit shows more of it from further away');
eq([emitStage(scythe, 0.5, 10), emitStage(scythe, 0.2, 10)], [0, 2], 'a light unit skips the wisps');
eq([emitStage(hound, 0.5, 10), emitStage(hound, 0.2, 10), emitStage(hound, 0.05, 10), emitStage(hound, 0.05, DAMAGE_FX.swarmRange + 1)], [0, 0, 3, 0],
  'the swarm shows its last stage only, and only close by');
eq([showsStumps(sexton, 20), showsStumps(sexton, 400), showsStumps(hound, 5)], [true, false, false], 'stumps: near and not for the swarm');
const stumps = stumpPoints(cathedral);
eq(stumps.map(s => s.bit), cathedral.zones.filter(z => z.hp).map((_, i) => i), 'one stump point per part zone, numbered like the parts mask');
ok(stumps.every(s => s.size > 0 && [s.x, s.y, s.z].every(Number.isFinite)), 'with a position and a size');

// A part that was shot off keeps smoking at its break point, whatever the unit's health.
{
  const { create } = await import('../../public/js/invasion/fx/unit-damage.js');
  const camera = new THREE.PerspectiveCamera(75, 16 / 9, 0.1, 400);
  camera.position.set(0, 14, 40);
  camera.lookAt(0, 12, 0);
  camera.updateMatrixWorld();
  const kindsFor = parts => {
    const view = new UnitView({ groundAt: () => 10 }), kinds = new Set();
    view.ingest({ t: 1000, rows: [encodeUnit({ id: 'choir:1', code: unitCode('stilt'), x: 0, y: 10, z: 0, yaw: 0, state: UNIT_STATE.MOVE, hp: 1, maxHp: 1, parts, aimYaw: 0, aimPitch: 0 })] });
    view.update(0.016, { serverTime: 1000, camera });
    const module = create({ units: view, camera, root: new THREE.Group(), particles: { emit: kind => { kinds.add(kind); return 1; } } });
    for (let i = 0; i < 90; i++) module.update(1 / 30);
    module.dispose();
    view.dispose();
    return kinds;
  };
  eq([...kindsFor(0)], [], 'a whole, healthy unit is clean');
  const lost = kindsFor(1);
  ok(lost.has('smoke') && lost.has('spark'), 'a unit that lost a part smokes and sparks where it broke off');
}

// --- hit classification ----------------------------------------------------------------------------------
const fx = (opts, amount = 100) => unitHitFx({ amount, value: amount, ...opts });
eq(fx({ weak: true, value: 300 }), UNIT_FX.WEAK, 'an open weak point');
eq(fx({ part: true, value: 60 }), UNIT_FX.PART, 'a part that took damage');
eq(fx({ weak: true, part: true, value: 60 }), UNIT_FX.WEAK, 'a weak part reads as the weak point');
eq(fx({ blocked: true, value: 0 }), UNIT_FX.BLOCK, 'a closed zone');
eq(fx({ value: 2 }), UNIT_FX.BLOCK, 'a shot that nearly nothing of is left');
eq(fx({ value: 25 }), UNIT_FX.ARMOR, 'plating that ate most of it');
eq(fx({ value: 60 }), null, 'a normal hit carries no tag');
eq([fx({ bullet: false, value: 0 }), fx({ bullet: false, value: 10 })], [null, null], 'blasts and fire never read as plating');
eq(fx({ part: true, value: 0, bullet: true }), UNIT_FX.BLOCK, 'a part already without health does nothing');
eq(Object.keys(HIT_MARK).sort(), Object.values(UNIT_FX).sort(), 'every tag has a hitmarker');
eq([UNIT_FX.WEAK, UNIT_FX.PART, UNIT_FX.ARMOR, UNIT_FX.BLOCK].map(hitMarkBright), [true, true, false, false], 'plating and blocks confirm nothing');
eq(['mgturret', 'tesla', 'mines', 'sentry'].map(isDefenceWeapon), [true, true, true, true], 'defence weapons are not the player\'s shots');
eq(['rifle', 'rocket', '', undefined].map(isDefenceWeapon), [false, false, false, false], 'a player weapon is');

// What the player sees and hears on a hit: its own marker per kind, and none for a turret's shot.
{
  const { CombatFeedback } = await import('../../public/js/combat/feedback.js');
  const log = [];
  const feedback = Object.assign(Object.create(CombatFeedback.prototype), {
    isRunning: () => true, getMyId: () => 'me', getPlayersCache: () => [], getSelfRow: () => null,
    roster: { hit() {}, death() {} },
    effects: { gore() {}, impact() {}, impacts: { spawnParticles() {} } },
    sfx: { impact() {}, pain() {}, hitmark: bright => log.push(['sfx', bright]), killConfirm: () => log.push(['sfx', 'kill']) },
    hud: { hitmark: kind => log.push(['mark', kind]), killfeed() {} },
    isImpactVisible: () => true, spawnDamageNumber: (ev) => log.push(['number', ev.uf ?? null]),
  });
  const hitEvent = (uf, w = 'rifle') => ({ kind: 'hit', victim: 'choir:9', attacker: 'me', dmg: 30, healthDamage: 30, w, vx: 1, vy: 2, vz: 3, ...(uf ? { uf } : {}) });
  const marks = [];
  for (const uf of [null, 'weak', 'part', 'armor', 'block']) {
    log.length = 0;
    feedback.handleEvent(hitEvent(uf));
    marks.push([uf, log.find(e => e[0] === 'mark')?.[1], log.find(e => e[0] === 'sfx')?.[1] ?? 'silent']);
  }
  eq(marks, [[null, 'body', false], ['weak', 'armor', true], ['part', 'part', true], ['armor', 'spark', false], ['block', 'block', 'silent']],
    'every kind has its marker; plating is dull, a block is silent here (invasion/audio.js voices it)');
  log.length = 0;
  feedback.handleEvent(hitEvent(null, 'mgturret'));
  ok(!log.some(e => e[0] === 'mark' || e[0] === 'sfx'), 'a turret hit gives the builder no hitmarker');
  log.length = 0;
  feedback.handleEvent({ kind: 'kill', victim: 'choir:9', killer: 'me', w: 'tesla' });
  ok(!log.length, 'nor a kill confirmation');
  feedback.handleEvent({ kind: 'kill', victim: 'choir:9', killer: 'me', w: 'rifle' });
  ok(log.some(e => e[0] === 'mark' && e[1] === 'kill'), 'but a kill of the player\'s own does');
}

// --- boss panel ------------------------------------------------------------------------------------------
{
  const knees = ['kneeFL', 'kneeFR', 'kneeRL', 'kneeRR'];
  const model = bossModel({ boss: { name: 'CATHEDRAL', hp: 9000, maxHp: 14000,
    parts: [...knees.map((id, i) => ({ id, alive: i > 0, hp: i ? 0.5 : 0 })), { id: 'turretFL', alive: true, hp: 0.25 }],
    cores: [{ id: 'heart', status: 'armored', left: 3 }] } });
  eq(model.parts.map(p => [p.label, p.kind, p.alive, p.hp]),
    [['KNEE FL', 'weak', false, 0], ['KNEE FR', 'weak', true, 0.5], ['KNEE RL', 'weak', true, 0.5], ['KNEE RR', 'weak', true, 0.5], ['TURRET FL', 'gun', true, 0.25]],
    'a chip per part: knees are weak points, turrets guns, a lost part is empty');
  eq(model.cores, [{ id: 'heart', label: 'HEART', status: 'armored', text: 'HEART ARMORED · 3 PARTS LEFT' }], 'the armored heart counts the parts left');
  eq(bossModel({ boss: { name: 'BASILICA', hp: 1, maxHp: 2, parts: [{ id: 'gunL', alive: true }], cores: [{ id: 'core', status: 'exposed', left: 0 }, { id: 'x', status: 'nonsense' }] } })
    .cores.map(c => c.text), ['CORE EXPOSED'], 'an unknown status is dropped');
  eq(bossModel({ boss: { name: 'ABBOT', hp: 1, maxHp: 2, parts: [{ id: 'trackL', alive: true }, { id: 'trackR', alive: false }] } }).parts.map(p => p.hp), [1, 0],
    'a server that sends only `alive` still fills the chips');
  eq(partLabel('howitzer'), 'HOWITZER', 'plain ids stay plain');
}

// --- force field -----------------------------------------------------------------------------------------
{
  eq(gatedZones(cathedral).map(z => z.id), ['heart'], 'the CATHEDRAL wears a field over its heart');
  eq(gatedZones(unitDef('basilica')).map(z => z.id), ['core'], 'the BASILICA over its furnace');
  eq(gatedZones(sexton).length + gatedZones(hound).length, 0, 'ordinary units wear none');
  const heart = gatedZones(cathedral)[0], knees = heart.requires;
  const lost = set => id => set.includes(id);
  eq([fieldClosed(heart, UNIT_STATE.SPECIAL, lost(knees)), fieldClosed(heart, UNIT_STATE.SPECIAL, lost(knees.slice(1))), fieldClosed(heart, UNIT_STATE.IDLE, lost(knees))],
    [false, true, true], 'it drops when the knees are gone and the unit kneels, and only then');
}

// The field itself, on a CATHEDRAL in front of the camera: shut at first sight, a burst when the heart opens, then gone.
{
  const { create } = await import('../../public/js/invasion/fx/forcefield.js');
  const camera = new THREE.PerspectiveCamera(75, 16 / 9, 0.1, 400);
  camera.position.set(0, 14, 60);
  camera.lookAt(0, 10, 0);
  camera.updateMatrixWorld();
  const view = new UnitView({ groundAt: () => 10 });
  view.ingest({ t: 1000, rows: [encodeUnit({ id: 'choir:1', code: unitCode('cathedral'), x: 0, y: 10, z: 0, yaw: 0, state: UNIT_STATE.MOVE, hp: 1, maxHp: 1, parts: 0, aimYaw: 0, aimPitch: 0 })] });
  view.update(0.016, { serverTime: 1000, camera });
  const root = new THREE.Group(), bursts = [];
  const module = create({ THREE, root, units: view, camera, fx: { sparks: () => bursts.push('sparks'), emit: kind => bursts.push(kind) } });
  const fields = () => root.children[0].children.length;
  module.update(0.1);
  eq(fields(), 1, 'a shut heart wears a field');
  const unit = view.get(1);
  unit.state = UNIT_STATE.SPECIAL;
  module.update(0.1);
  ok(fields() === 1 && !bursts.length, 'a kneeling boss with its knees on stays armored');
  for (const knee of ['kneeFL', 'kneeFR', 'kneeRL', 'kneeRR']) unit.parts |= 1 << unit.type.zoneBits.get(knee);
  module.update(0.1);
  ok(bursts.includes('sparks'), 'the field bursts when the last requirement is gone');
  for (let i = 0; i < 8; i++) module.update(0.1);
  eq(fields(), 0, 'and is removed once the flare is out');
  unit.state = UNIT_STATE.IDLE;
  module.update(0.1);
  eq(fields(), 1, 'it comes back when the window shuts');
  module.dispose();
  eq(root.children.length, 0, 'dispose clears it');
  view.dispose();
}

// --- Tesla bolts: finite vertex colours ----------------------------------------------------------------------
{
  const parent = new THREE.Group();
  const bolts = createBolts({ camera: { position: { x: 0, y: 5, z: 30 } } }, parent);
  bolts.add([0, 10, 0], [6, 2, 3], { life: 0.4 });
  bolts.update(0.016);
  for (const mesh of parent.children) {
    const count = mesh.geometry.drawRange.count;
    ok(count > 0, 'a bolt draws');
    const colors = mesh.geometry.getAttribute('color').array.subarray(0, count * 3);
    ok(colors.every(Number.isFinite) && colors.some(c => c > 0.1), 'with finite, lit vertex colours (a NaN here is what turned the lightning black)');
  }
  bolts.dispose();
}

// --- scrap: the biggest parts of a heavy wreck stay -----------------------------------------------------------
{
  const row = (n, id, x, z) => encodeUnit({ id: `choir:${n}`, code: unitCode(id), x, y: 10, z, yaw: 0, state: UNIT_STATE.MOVE, hp: 1, maxHp: 1, parts: 0, aimYaw: 0, aimPitch: 0 });
  const camera = new THREE.PerspectiveCamera(75, 16 / 9, 0.1, 400);
  camera.position.set(0, 14, 60);
  camera.lookAt(0, 10, 0);
  camera.updateMatrixWorld();
  const view = new UnitView({ groundAt: () => 10 });
  const kill = (ids, from) => {
    view.ingest({ t: 1000, rows: ids.map((id, i) => row(from + i, id, (i % 8) * 4 - 14, Math.floor(i / 8) * 6)) });
    view.update(0.016, { serverTime: 1000, camera });
    ids.forEach((id, i) => view.death(from + i, unitCode(id), (i % 8) * 4 - 14, 10, Math.floor(i / 8) * 6, 0));
  };
  const run = seconds => { let stats; for (let i = 0; i < seconds * 10; i++) stats = view.update(0.1, { serverTime: 1000, camera }); return stats; };

  kill(['sexton'], 1);
  let stats = run(40);
  eq([stats.wrecks, stats.dying], [0, 0], 'the wreck is over');
  ok(stats.scrap >= 1 && stats.scrap <= 3, `and leaves a few pieces (${stats.scrap})`);
  const first = view.scrap.map(p => p.matrix.elements.slice());
  run(5);
  eq(view.scrap.map(p => p.matrix.elements.slice()), first, 'which lie still: no simulation');
  ok(view.scrap.every(p => p.matrix.elements.every(Number.isFinite) && Number.isFinite(p.radius)), 'with finite transforms');

  kill(['mite', 'hound', 'acolyte', 'moth'], 100);
  const before = view.scrap.length;
  run(40);
  eq(view.scrap.length, before, 'light units leave none');

  kill(Array(14).fill('sexton'), 200);
  stats = run(40);
  eq(stats.scrap, 40, 'the field holds at most 40 pieces');
  ok(view.scrap.every(p => p.matrix.elements.every(Number.isFinite)), 'newest in, oldest out');
  view.clear();
  eq(view.scrap.length, 0, 'a restart clears the field');
  view.dispose();
}

console.log(`invasion visual damage: ${checks} checks passed`);
