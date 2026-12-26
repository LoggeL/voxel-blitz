// REQUIEM battleships (server/modes/conquest/invasion/extras/flagship/): vanguard in Wave 9, two-ship battle
// squadron in Wave 12, main guns, true voxel block-cutting eye laser, flak, pods, multi-ship client FX,
// and that the Wave 12 finale only begins once the CATHEDRAL and every REQUIEM lie on the ground.
//   node tools/invasion/x-flagship-test.mjs
import assert from 'node:assert/strict';
import * as THREE from '../../public/js/vendor/three.module.js';
import { FLAGSHIP, PARTS, PHASE } from '../../shared/invasion/extras/flagship.js';
import { INVASION_RULES, WAVE_PLANS } from '../../shared/invasion/rules.js';
import { unitDef } from '../../shared/invasion/units/index.js';
import { UNIT_STATE, encodeUnit } from '../../shared/invasion/wire.js';
import { AIR, BEDROCK, CONCRETE, METAL, SCORCHED_EARTH, STONE } from '../../shared/world/blocks.js';
import { GameEngine } from '../../server/game.js';
import { TICK_MS } from '../../server/protocol/admission.js';
import { createMapState, getMapMeta } from '../../shared/worlddata.js';
import { UnitView } from '../../public/js/invasion/units/view.js';
import { create as createClientFlagship } from '../../public/js/invasion/extras/flagship/index.js';
import { EXTRA_SOUNDS } from '../../public/js/invasion/audio/extras/index.js';

let checks = 0;
const ok = (value, label) => { assert.ok(value, label); checks++; };
const eq = (a, b, label) => { assert.deepEqual(a, b, label); checks++; };

const rows = [], blockEvents = [], blockDeltas = [];
const world = createMapState('longwatch');
const engine = new GameEngine({
  mode: 'conquest', conquestVariant: 'invasion', mapMeta: getMapMeta('longwatch'), world, rules: { invasionSeed: 7 },
  broadcast(snap) {
    rows.push(...snap.events.filter(e => e.kind === 'inv_fx').flatMap(e => e.list));
    blockEvents.push(...snap.events.filter(e => e.kind === 'block'));
    if (snap.blocks?.length) blockDeltas.push(...snap.blocks);
  },
});
const policy = engine.mode.policy, { units, waves } = policy, api = units.api, mod = policy.extras.module('flagship'), ext = policy.extras.get('flagship');
policy.debugEnabled = true;
engine.addClient('h1', 'h1');
const step = ticks => { while (ticks-- > 0) engine.step(TICK_MS); };
step(5);
const p = engine.entities.get('h1');
for (const e of engine.entities.values()) if (e !== p) e.takeDamage = () => false;
const stand = (x, z) => Object.assign(p, { x, z, y: api.topY(x, z), vx: 0, vy: 0, vz: 0, hp: 100, state: 'alive', spawnProtected: false, spawnProtectedUntil: 0 });
const debug = arg => policy._debug({ command: 'x', arg: `flagship_${arg}` }, p);
const fx = kind => [...rows, ...policy.fx].filter(row => row[0] === `x_flagship_${kind}`);
const until = (test, seconds, each = null) => { let n = seconds * 60; while (n-- > 0 && !test()) { each?.(); engine.step(TICK_MS); } return test(); };
const hit = (u, zone, amount, cls = 'he', weapon = 'rocket') => {
  u.body.markHit(zone, null, cls);
  if (u.body.takeDamage(amount, false, p, weapon)) engine.killPlayer(u.body, p, weapon, false);
};
for (const system of [policy.barrage, policy.strayfire, policy.outposts, policy.fieldworks]) system.tick = () => {};
const post = policy.lines.frontLine().def.post;

// --- over the field: guns, block-cutting eye laser, blind, pods, front tracking, crash -------------------
{
  const step_ = waves.step;
  waves.step = () => null;
  waves.phase = 'assault'; waves.wave = 11;
  stand(post.x - 4, post.z);
  ok(debug('go').ok && !debug('go').ok, 'go spawns one primary ship');
  const { ship } = mod, { u } = ship;
  ok(u.y > post.y + 80 && u.x > post.x + 170 && unitDef('requiem').static && units.mobileCount === 0, 'it starts high over the Forge and is no unit of the wave');
  let calm = true;
  ok(until(() => ship.phase === PHASE.FIGHT, FLAGSHIP.course.arriveS + 1, () => { calm &&= !fx('gun').length; }) && calm, 'it comes down first and shoots then');
  ok(Math.abs(u.x - post.x - FLAGSHIP.course.ahead) < 1.5 && Math.abs(u.y - post.y - FLAGSHIP.course.height) < 1.5 && Math.abs(Math.sin(u.yaw)) < 0.05, 'broadside in front of the post');
  eq(units.bossSnapshot().parts.map(part => [part.id, part.alive]), [['gunA', true], ['gunB', true], ['gunC', true], ['flak', true]], 'the panel shows its guns');

  // Three guns, two shells each, with rings that leave time to run; mortar pits first.
  const pit = policy.structures.place('mortar', { x: Math.floor(post.x) - 24, y: Math.round(api.groundY(post.x - 24, post.z + 20)), z: Math.floor(post.z) + 20 }, 1, null, { free: true, instant: true });
  ok(pit.ok, 'a mortar pit behind the post');
  p.invulnerable = true;
  p.takeDamage = () => false;
  ok(until(() => fx('gun').length >= 6, 10), 'the first salvo');
  const salvo = fx('gun').slice(0, 6);
  eq([...new Set(salvo.map(row => row[1]))].sort(), [0, 1, 2], 'all three guns fire');
  ok(rows.filter(row => row[0] === 'telegraph' && row[6] === 'requiem').every(row => row[5] === FLAGSHIP.gun.flightMs), 'every shell shows its ring as long as it flies');
  let aimed = 0;
  for (let i = 0; i < 12; i++) { ship.salvo(); step(170); }
  for (const row of fx('gun')) if (Math.hypot(row[2] - pit.structure.x, row[4] - pit.structure.z) < 12) aimed++;
  ok(aimed >= 6, `${aimed} shells at the mortar pit`);
  ok(!policy.structures.get(pit.structure.id), 'which does not stand that');

  // The eye: true continuous block-cutting laser through terrain, stone/concrete cover, and player-built walls!
  until(() => !ship.eye, 20);
  rows.length = 0; blockEvents.length = 0; blockDeltas.length = 0;
  // Build a test fortification line (concrete wall + steel wall) and an extra concrete/stone bunker pillar right on the cut path.
  const cutX = Math.floor(post.x) + 12, cutZ0 = Math.floor(post.z) - 22, cutZ1 = Math.floor(post.z) + 22;
  const wallY = Math.round(api.groundY(cutX + 0.5, post.z - 8));
  const cWall = policy.structures.place('wall', { x: cutX, y: wallY, z: Math.floor(post.z) - 8 }, 0, null, { free: true, instant: true });
  const cMount = policy.structures.place('mgturret', { x: cutX, y: wallY + 3, z: Math.floor(post.z) - 8 }, 0, null, { free: true, instant: true });
  const sWallY = Math.round(api.groundY(cutX + 0.5, post.z + 10));
  const sWall = policy.structures.place('steelwall', { x: cutX, y: sWallY, z: Math.floor(post.z) + 10 }, 0, null, { free: true, instant: true });
  ok(cWall.ok && cMount.ok && cMount.structure.wallMount && sWall.ok, 'concrete wall with mounted MG turret and steel wall placed across the laser path');
  // Also erect a hard concrete & metal map pillar right in the laser sweep to verify hard-material slicing.
  const pillarZ = Math.floor(post.z) + 2, pillarBase = Math.floor(api.groundY(cutX + 0.5, pillarZ + 0.5));
  for (let dy = 0; dy < 4; dy++) {
    world.setBlock(cutX, pillarBase + dy, pillarZ, dy % 2 ? METAL : CONCRETE);
    world.setBlock(cutX, pillarBase + dy, pillarZ + 1, STONE);
  }
  const cWallCellsBefore = cWall.structure.cells.map(([x, y, z]) => [x, y, z]);
  const cMountCellsBefore = cMount.structure.cells.map(([x, y, z]) => [x, y, z]);
  const sWallCellsBefore = sWall.structure.cells.map(([x, y, z]) => [x, y, z]);
  const groundBeforeZ = Math.floor(post.z) - 16;
  const terrainTopBefore = Math.floor(api.groundY(cutX + 0.5, groundBeforeZ + 0.5)) - 1;
  const cutsBefore = ship.blocksCut;

  ok(ship.openEye({ x0: cutX + 0.5, z0: cutZ0 + 0.5, x1: cutX + 0.5, z1: cutZ1 + 0.5 }) && u.state === UNIT_STATE.SPECIAL, 'the eye opens');
  const rings = policy.fx.concat(rows).filter(row => row[6] === 'requiem_eye');
  ok(rings.length > 10 && rings[0][5] >= FLAGSHIP.eye.chargeMs - 20 && rings.at(-1)[5] > rings[0][5] + 3000, 'the line is on the ground before it burns, end after end');
  ok(until(() => rows.some(row => row[0] === 'boom' && row[5] === 'requiem_eye'), 7), 'and then it burns');
  ok(until(() => !ship.eye, 7) && u.state === UNIT_STATE.IDLE, 'and closes');

  // Verify real authoritative voxel destruction & replication!
  const cutCount = ship.blocksCut - cutsBefore;
  ok(cutCount >= 35, `laser carved ${cutCount} blocks along the trench`);
  const pillarLeft = [0, 1, 2, 3].filter(dy => world.getBlock(cutX, pillarBase + dy, pillarZ) !== AIR).length;
  const stoneLeft = [0, 1, 2, 3].filter(dy => world.getBlock(cutX, pillarBase + dy, pillarZ + 1) !== AIR).length;
  eq([pillarLeft, stoneLeft], [0, 0], 'laser slices completely through hard concrete, metal, and stone cover');
  const cWallRemaining = cWallCellsBefore.filter(([x, y, z]) => world.getBlock(x, y, z) !== AIR && y >= wallY).length;
  const sWallRemaining = sWallCellsBefore.filter(([x, y, z]) => world.getBlock(x, y, z) !== AIR && y >= sWallY).length;
  ok(cWallRemaining < cWallCellsBefore.length && (!policy.structures.get(cWall.structure.id) || cWall.structure.hp < cWall.structure.maxHp),
    `laser slices and damages player concrete wall (${cWallRemaining}/${cWallCellsBefore.length} blocks left)`);
  const cMountFloating = cMountCellsBefore.filter(([x, y, z]) => world.getBlock(x, y, z) !== AIR).length;
  ok(!policy.structures.get(cMount.structure.id) && cMountFloating === 0,
    `laser slicing supporting wall cleanly collapses wall-mounted turret with zero floating voxels (${cMountFloating} left)`);
  ok(sWallRemaining < sWallCellsBefore.length && (!policy.structures.get(sWall.structure.id) || sWall.structure.hp < sWall.structure.maxHp),
    `laser slices and damages player steel wall (${sWallRemaining}/${sWallCellsBefore.length} blocks left)`);
  ok(world.getBlock(cutX, terrainTopBefore, groundBeforeZ) === AIR, 'laser carves down into natural terrain voxels');
  // Scorched trench floor below the cut.
  let foundScorched = false;
  for (let dz = cutZ0; dz <= cutZ1 && !foundScorched; dz++) {
    for (let y = 2; y < terrainTopBefore + 4; y++) {
      if (world.getBlock(cutX, y, dz) === SCORCHED_EARTH) { foundScorched = true; break; }
    }
  }
  ok(foundScorched, 'laser scorches the newly carved trench floor');
  ok(world.getBlock(cutX, 0, groundBeforeZ) === BEDROCK || world.getBlock(cutX, 1, groundBeforeZ) !== AIR, 'bedrock / floor safety preserved');
  ok(blockDeltas.length >= 25 && blockEvents.length >= 25, `laser block edits replicate to clients (${blockDeltas.length} deltas, ${blockEvents.length} events)`);

  // Blinding the open eye still interrupts the laser and silences the ship.
  rows.length = 0;
  ship.openEye();
  const hp = u.hp;
  for (let i = 0; i < 40 && ship.eye; i++) hit(u, 'eye', 100);
  ok(!ship.eye && ship.blind && u.state === UNIT_STATE.STAGGER && fx('blind').length === 1, 'hit hard into the open eye it goes blind');
  ok(policy.fx.concat(rows).some(row => row[0] === 'tend' && row[1] === 'flagship:eye') && u.hp < hp - u.maxHp * FLAGSHIP.eye.share, 'the line goes out, and that hurts');
  const quiet = fx('gun').length;
  step(60 * 6);
  eq(fx('gun').length, quiet, 'a blind ship does not shoot');
  eq(units.bossSnapshot().phase.id, 'blind', 'the panel says so');

  // Pods keep the ground busy, not full.
  ok(until(() => policy.droppods.pending > 0 || units.mobileCount > 0, 40), 'it sends infantry');
  for (const x of units.list()) if (x !== u) units.kill(x, { silent: true });

  // The front falls back: it follows. Left alone it comes closer.
  policy.lines.setFront(2);
  const next = policy.lines.frontLine().def.post;
  ok(until(() => Math.abs(u.x - next.x - FLAGSHIP.course.ahead) < 14, 40), 'it follows the front');
  for (let i = 0; i < 9; i++) ship.closer();
  eq(ship.step, FLAGSHIP.course.steps, 'and comes closer only so far');
  policy.lines.setFront(1);

  // The guns are the ship.
  rows.length = 0;
  for (const gun of PARTS.guns) { ok(ship.flying, `${gun.id} is still on`); for (let i = 0; i < 80 && !api.partLost(u, gun.id); i++) hit(u, gun.id, 200); }
  ok(!ship.flying && u.state === UNIT_STATE.SPECIAL2, 'without its three guns it falls');
  eq(fx('lost').map(row => row[2]), [2, 1], 'and every gun counts');
  ok(u.hp > 0 && u.alive, 'in its own time');
  const supply = policy.economy.supply;
  ok(until(() => !u.alive, 10) && fx('crash').length === 1, 'and hits the ground');
  step(5);
  ok(policy.economy.supply > supply, 'paid for');
  eq([mod.ship, policy.extras.any('onHold')], [null, false], 'and is gone');
  waves.step = step_;
}

// --- Wave 9 vanguard raid: battleship pulled earlier into the campaign -----------------------------------
{
  for (const x of units.list()) units.kill(x, { silent: true });
  Object.assign(waves, { wave: 8, deployed: true, started: true, lineLost: false });
  waves._build(engine.now, INVASION_RULES.buildMs);
  waves.skip(engine.now);
  step(2);
  eq([waves.phase, waves.wave, mod.queued, ext.pending], ['assault', 9, 1, true], 'Wave 9 queues the vanguard battleship');
  waves.pushIndex = FLAGSHIP.vanguard.push;
  ok(until(() => mod.ships.length === 1, 5), 'vanguard REQUIEM descends on Push 2 of Wave 9');
  const vanguard = mod.ships[0];
  ok(vanguard.u.maxHp < unitDef('requiem').hp, `vanguard HP is tuned for Wave 9 (${vanguard.u.maxHp})`);
  ok(policy.extras.any('onHold'), 'Wave 9 stays open until the vanguard battleship falls');
  vanguard.bringDown();
  ok(until(() => !vanguard.u.alive, 12), 'vanguard crashes cleanly');
  step(2);
  eq([mod.ships.length, ext.pending], [0, false], 'Wave 9 flagship cleared');
}

// --- Wave 12 finale: cleaner 4-push structure + 2-ship REQUIEM squadron + CATHEDRAL ----------------------
{
  eq(WAVE_PLANS[11].pushes.length, 4, 'Wave 12 has 4 cleaner pushes');
  ok(!WAVE_PLANS[11].pushes.some(push => push.must?.abbot), 'Wave 12 drops the redundant ABBOT clutter');

  for (const x of units.list()) units.kill(x, { silent: true });
  Object.assign(waves, { wave: 11, deployed: true, started: true, lineLost: false });
  waves._build(engine.now, INVASION_RULES.buildMs);
  waves.skip(engine.now);
  step(2);
  eq([waves.phase, waves.wave, mod.queued, ext.pending], ['assault', 12, 2, true], 'Wave 12 owes a two-ship battle squadron');
  policy.lines.step = () => {};
  ok(waves.plan.pushes.length > FLAGSHIP.secondPush, 'Wave 12 has pushes for both ships');

  // Push 2 brings REQUIEM I; CATHEDRAL joins; CATHEDRAL < 50% brings REQUIEM II.
  waves.pushIndex = FLAGSHIP.push;
  ok(until(() => mod.ships.length === 1, 5), 'REQUIEM I descends on Push 2');
  const ship1 = mod.ships[0];
  ship1.skip();
  const boss = units.spawn('cathedral', post.x + 90, api.groundY(post.x + 90, post.z), post.z, { force: true });
  eq(units.bossesSnapshot().map(b => b.name), ['REQUIEM', 'CATHEDRAL'], '2 simultaneous bosses visible immediately');

  boss.hp = boss.maxHp * 0.4;
  ok(until(() => mod.ships.length === 2, 5), 'REQUIEM II joins when the CATHEDRAL is in trouble');
  const ship2 = mod.ships[1];
  ship2.skip();
  ok(Math.abs(ship1.u.z - ship2.u.z) >= 80, `ships keep formation separation along Z (${Math.abs(ship1.u.z - ship2.u.z).toFixed(0)} m)`);
  eq(units.bossesSnapshot().map(b => [b.name, b.tag ?? '']), [['REQUIEM', 'I'], ['CATHEDRAL', ''], ['REQUIEM', 'II']], 'all 3 finale bosses in bossesSnapshot');
  eq(mod.snapshot().ships.length, 2, 'x.flagship snapshot lists both battleships');

  // Killing CATHEDRAL and Ship I while Ship II still flies MUST NOT trigger victory yet!
  units.kill(boss, { killer: p });
  step(3);
  ok(policy.finale.felled && !policy.finale.active && !policy.finale.locked, 'CATHEDRAL alone is not the end');
  waves.queue = []; waves.pushLeft = 0; waves.pods = [];
  for (const x of units.list()) if (x !== ship1.u && x !== ship2.u) units.kill(x, { silent: true });
  waves.pushIndex = waves.plan.pushes.length - 1;
  ship1.bringDown();
  ok(until(() => !ship1.u.alive, 12), 'Ship I goes down');
  step(30);
  ok(!policy.finale.active && waves.phase === 'assault', 'Ship II flying still holds Wave 12 open');

  // Bringing down Ship II triggers the finale and victory!
  hit(ship2.u, 'hull', 1);
  ship2.bringDown();
  ok(policy.finale.locked, 'no line falls while the last battleship goes down');
  ok(until(() => policy.finale.active, 12), 'the last ship crashing triggers the finale');
  ok(until(() => policy.phase !== 'live' || waves.phase !== 'assault', 12), 'and the wave is over');
}

// --- Multi-ship client module: simultaneous laser beams, cross-ship isolation & fleet banners -------------
{
  const root = new THREE.Group(), view = new UnitView({ parent: root }), sounds = [], notices = [], fxCalls = [];
  let state = { front: 1, x: { flagship: { n: 101, p: PHASE.FIGHT, ships: [{ n: 101, p: PHASE.FIGHT, tag: 'I' }, { n: 102, p: PHASE.FIGHT, tag: 'II' }] } } };
  const fxStub = {
    registerStyle() {},
    emit(kind, pos) { fxCalls.push([kind, pos]); },
    sparks() {},
    shards() {},
    shakeAt() {},
    explosion(x, y, z) { fxCalls.push(['explosion', [x, y, z]]); },
  };
  const ctx = {
    root, units: view, fx: fxStub, players: [], mapMeta: getMapMeta('longwatch'),
    get state() { return state; },
    groundAt: () => 20,
    announce(item) { notices.push(item); },
    sound(name) { assert.ok(EXTRA_SOUNDS[name], `sound ${name}`); sounds.push(name); },
  };
  const client = createClientFlagship(ctx);
  const { unitCode } = await import('../../shared/invasion/units/index.js');
  const r1 = encodeUnit({ id: 'choir:101', code: unitCode('requiem'), x: 870, y: 50, z: 106, yaw: 0, state: UNIT_STATE.SPECIAL, hp: 1, maxHp: 1, parts: 0, aimYaw: 0, aimPitch: 0 });
  const r2 = encodeUnit({ id: 'choir:102', code: unitCode('requiem'), x: 882, y: 54, z: 214, yaw: Math.PI, state: UNIT_STATE.SPECIAL, hp: 1, maxHp: 1, parts: 0, aimYaw: 0, aimPitch: 0 });
  // Only Ship 101 has arrived in units view yet while x.flagship already lists [101, 102].
  view.ingest({ t: 1000, rows: [r1] });
  view.update(0.05, { serverTime: 1000 });
  client.onState(state);

  // Simultaneous fleet arrival announcements: first ship gets "LEAVES THE FLEET", second gets "ANOTHER BATTLESHIP".
  client.onEvent(['x_flagship_come', 101]);
  client.onEvent(['x_flagship_come', 102]);
  ok(notices.length === 2 && notices[0].detail.includes('LEAVES THE FLEET') && notices[1].detail.includes('ANOTHER BATTLESHIP'),
    'first ship announces fleet departure and second announces joining formation');

  // Cross-ship isolation: gun, blind, and eye events for missing ship 102 must NEVER route onto living ship 101.
  fxCalls.length = 0;
  client.onEvent(['x_flagship_gun', 0, 810, 20, 200, 2900, 102]);
  eq([view.get(101).data.guns, fxCalls.length], [undefined, 0], 'missing ship gun event does not fire on ship 101');
  client.onEvent(['x_flagship_blind', 8000, 102]);
  eq(fxCalls.length, 0, 'missing ship blind event does not blast on ship 101');
  client.onEvent(['x_flagship_eye', 810, 180, 810, 240, 100, 4000, 102]);
  client.update(0.05);
  const beamMeshPre = client.group.children.find(o => o.isInstancedMesh);
  ok(client.sweeps.has(102) && (!beamMeshPre || !beamMeshPre.visible || beamMeshPre.count === 0),
    'missing ship sweep stays queued without routing onto ship 101');

  // Once ship 102 arrives, both ships render their own 3-layer laser beams from their own eye poses.
  view.ingest({ t: 1050, rows: [r1, r2] });
  view.update(0.05, { serverTime: 1050 });
  client.onEvent(['x_flagship_eye', 810, 80, 810, 140, 100, 4000, 101]);
  eq(client.sweeps.size, 2, 'client tracks two simultaneous laser sweeps');
  client.update(0.2); // both transition from charging to burning!
  const beamMesh = client.group.children.find(o => o.isInstancedMesh);
  ok(beamMesh && beamMesh.visible && beamMesh.count === 6, `both ships render 3-layer laser beams simultaneously (${beamMesh?.count})`);
  const m2 = new THREE.Matrix4(), m1 = new THREE.Matrix4();
  // Map iteration order: 102 was inserted first (instances 0..2), 101 second (instances 3..5).
  beamMesh.getMatrixAt(0, m2);
  beamMesh.getMatrixAt(3, m1);
  ok(m1.elements[14] < 130 && m2.elements[14] > 180,
    `each ship's laser originates from its own eye pose (ship1 z=${m1.elements[14].toFixed(1)}, ship2 z=${m2.elements[14].toFixed(1)})`);
  ok(sounds.includes('flagshipBeam'), 'laser beam sound triggered');
  client.dispose();
  view.dispose();
}

// --- campaign + encore schedule --------------------------------------------------------------------------
{
  const waves_ = [], counts = [];
  for (let n = 1; n <= 30; n++) {
    mod.reset();
    mod.onWave(n, 'assault');
    if (mod.due !== null) { waves_.push(n); counts.push([n, mod.queued]); }
  }
  eq(waves_, [9, 12, 17, 23, 29], 'flagship waves: Wave 9 vanguard, Wave 12 finale, Encore 17/23/29');
  eq(counts, [[9, 1], [12, 2], [17, 1], [23, 2], [29, 2]], 'ship counts escalate cleanly from solo vanguard to twin battle squadrons');
  mod.reset();
}
eq([units.errors, policy.extras.lastError], [0, null], 'nothing threw');
console.log(`x-flagship-test: ${checks} checks passed`);
process.exit(0);
