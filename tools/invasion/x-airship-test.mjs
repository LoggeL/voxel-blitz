// EVENSONG, the organ airship (server/modes/conquest/invasion/extras/airship/): when it comes, its run, the lights,
// the bells, the singers, gas and fire, engines, support calls, the crash and the wreck, and what all of it costs.
//   node tools/invasion/x-airship-test.mjs
import assert from 'node:assert/strict';
import { AIRSHIP, CELLS, PHASE, wreckFeet } from '../../shared/invasion/extras/airship.js';
import { UNIT_DEFS, unitDef } from '../../shared/invasion/units/index.js';
import { SUPPORT_CALLS, WAVE_PLANS } from '../../shared/invasion/rules.js';
import { UNIT_STATE, encodeUnit } from '../../shared/invasion/wire.js';
import { CORRUGATED_STEEL } from '../../shared/world/blocks.js';
import { create } from '../../server/modes/conquest/invasion/extras/airship/index.js';
import { GameEngine } from '../../server/game.js';
import { TICK_MS } from '../../server/protocol/admission.js';
import { createMapState, getMapMeta } from '../../shared/worlddata.js';

let checks = 0;
const ok = (value, label) => { assert.ok(value, label); checks++; };
const eq = (a, b, label) => { assert.deepEqual(a, b, label); checks++; };

// --- when it comes -----------------------------------------------------------------------------------------
{
  const seen = new Set();
  for (let seed = 1; seed <= 60; seed++) {
    const kitchen = AIRSHIP.waves[1][seed % 3], ship = create({ waves: { seed }, units: {}, extras: { get: id => (id === 'strider' ? { waveOf: () => kitchen } : null) } });
    ship.reset();
    ship.onWave(1, 'build');
    const [a, b] = ship.waves;
    ok(AIRSHIP.waves[0].includes(a) && AIRSHIP.waves[1].includes(b), `seed ${seed}: once early, once late`);
    ok(b !== kitchen, `seed ${seed}: not in the wave of the walking kitchen`);
    seen.add(a); seen.add(b);
  }
  eq(seen.size, AIRSHIP.waves.flat().length, 'every one of its waves comes up');
  const boss = /abbot|basilica|cathedral/;
  for (const n of seen) ok(!boss.test(JSON.stringify(WAVE_PLANS[n - 1])), `no boss in wave ${n}`);
}

// --- one match for the rest ----------------------------------------------------------------------------------
const world = createMapState('longwatch'), rows = [];
const engine = new GameEngine({ mode: 'conquest', conquestVariant: 'invasion', mapMeta: getMapMeta('longwatch'), world, rules: { invasionSeed: 7 },
  broadcast(snap) { rows.push(...snap.events.filter(e => e.kind === 'inv_fx').flatMap(e => e.list)); } });
const policy = engine.mode.policy, units = policy.units, api = units.api, mod = policy.extras.module('airship');
policy.debugEnabled = true;
engine.addClient('h1', 'h1');
const step = ticks => { while (ticks-- > 0) engine.step(TICK_MS); };
step(5);
const p = engine.entities.get('h1');
// The waves stand still.
policy.waves.step = () => null;
// Only the airship and the one soldier are looked at here: nobody else shoots, nobody else is hit.
for (const e of engine.entities.values()) if (e !== p) e.takeDamage = () => false;
const stand = (x, z) => Object.assign(p, { x, z, y: api.topY(x, z), vx: 0, vy: 0, vz: 0, hp: 100, state: 'alive', spawnProtected: false, spawnProtectedUntil: 0 });
const debug = arg => policy._debug({ command: 'x', arg: `airship_${arg}` }, p);
const fx = kind => [...rows, ...policy.fx].filter(row => row[0] === `x_airship_${kind}`);
const until = (test, seconds, each = null) => { let n = seconds * 60; while (n-- > 0 && !test()) { each?.(); engine.step(TICK_MS); } return test(); };
const go = ({ run = true } = {}) => {
  debug('clear'); rows.length = 0;
  if (mod.ship) { mod.ship.leave(); units.kill(mod.ship.u, { silent: true }); step(200); }
  rows.length = 0;
  ok(debug('go').ok, 'it starts');
  if (run) debug('run');
  return mod.ship;
};
const hit = (u, zone, amount, cls = 'small', weapon = 'rifle') => {
  u.body.markHit(zone, null, cls);
  if (u.body.takeDamage(amount, false, p, weapon)) engine.killPlayer(u.body, p, weapon, false);
};
const tricks = [];
const overkill = policy.extras.get.bind(policy.extras);
policy.extras.get = id => (id === 'overkill' ? { trick: (who, name) => tricks.push([who, name]) } : overkill(id));

// --- nobody shoots: it crosses, does its work and goes home ----------------------------------------------------
{
  const def = unitDef(AIRSHIP.unit), before = units.mobileCount, ship = go({ run: false }), u = ship.u;
  ok(def.static && units.mobileCount === before, 'it does not hold a wave open');
  ok(u.y > ship.level + 50 && u.x > ship.post.x + 150, 'it starts in the clouds over the Forge');
  eq(units.bossSnapshot().name, 'EVENSONG', 'it has the boss bar');
  eq(units.bossSnapshot().parts.map(part => [part.id, part.hp, part.alive]), ['gas', 'engines', 'lamps', 'rack', 'gondola'].map(id => [id, 1, true]), 'with one chip a kind of module');
  const post = ship.post;
  stand(post.x + 14, post.z - 6);
  let low = Infinity, spent = 0, ticks = 0;
  const tick = mod.tick;
  mod.tick = s => { const t = performance.now(); tick.call(mod, s); spent += performance.now() - t; ticks++; };
  ok(until(() => ship.phase === PHASE.RUN, 60), 'it reaches its run');
  ok(policy._unitDistance(u.x, u.z) > 0 && policy._unitsAtDeploy(policy.lines.frontLine().def) === 0, 'deploy points under it stay open');
  ok(until(() => !mod.ship, 130, () => {
    p.hp = 100; low = Math.min(low, u.y - ship.level);
    if (Math.hypot(p.x - post.x - 14, p.z - post.z + 6) > 2) stand(post.x + 14, post.z - 6); // blasts push him out of the light
  }), 'and it leaves by itself');
  mod.tick = tick;
  ok(low > -2, 'it keeps its height');
  eq(fx('bell').length, 8, 'all bells are rung');
  ok(fx('mark').length >= 1 && rows.filter(r => r[0] === 'telegraph' && r[6] === 'howitzer').length >= AIRSHIP.mark.shells, 'a light found the soldier in the open, the guns answered');
  eq(fx('ropes').length, 2, 'singers twice');
  ok(units.list().filter(o => o.data.noPay).every(o => o.def.id === 'acolyte' || o.def.id === 'zealot'), 'riflemen');
  eq(policy.economy.onKill({ def: { supply: 50 }, data: { noPay: true } }), 0, 'who pay nothing');
  eq(fx('out').length, 1, 'with a postlude');
  eq(mod.snapshot(), null, 'nothing of it stays in the state');
  ok(spent / ticks < 0.15, `${(spent / ticks).toFixed(4)} ms per tick`);
  console.log(`  run without resistance: ${(ticks / 60).toFixed(0)} s, ${(spent / ticks).toFixed(4)} ms per tick`);
  for (const o of units.list()) units.kill(o, { silent: true });
}

// --- light and cover -------------------------------------------------------------------------------------------
{
  const ship = go(), at = ship.post, lamp = ship.lamps.lamps[0], x = Math.floor(at.x + 14), z = Math.floor(ship.u.z + 4);
  stand(x + 0.5, z + 0.5);
  const y = Math.floor(p.y) + 3, roof = [];
  for (let dx = -7; dx <= 7; dx++) for (let dz = -7; dz <= 7; dz++) { roof.push([x + dx, y, z + dz, world.getBlock(x + dx, y, z + dz)]); engine.structure.authored(() => world.setBlock(x + dx, y, z + dz, CORRUGATED_STEEL)); }
  const shine = seconds => until(() => fx('mark').some(row => row[1] === 'h1'), seconds, () => { p.hp = 100; lamp.x = p.x; lamp.z = p.z; });
  ok(!shine(4), 'a roof keeps the light off');
  for (const cell of roof) world.setBlock(...cell);
  ok(shine(4) && units.marked.get('h1') === AIRSHIP.mark.nearer, 'without one he is marked, and the Choir looks his way');
  debug('lampBow'); debug('lampAft'); rows.length = 0; units.marked.clear();
  mod.ship.lamps.tick(0, true);
  step(60);
  eq(mod.snapshot().l.filter((_, i) => i % 3 === 2), [-1, -1], 'shot out');
}

// --- bells --------------------------------------------------------------------------------------------------------
{
  const ship = go();
  debug('open');
  ok(until(() => ship.bells.count < 8, 8), 'the first one falls');
  const shell = units.ordnance.find(o => o.style === 'airship_bell');
  stand(shell.x, shell.z); p.y = shell.y;
  until(() => fx('inside').length, 4, () => Object.assign(p, { x: shell.x, z: shell.z, y: shell.y, hp: 100 }));
  step(6);
  ok(fx('inside').length === 1 && p.hp === 100 && p.state === 'alive', 'exactly in the middle nothing happens');
  ok(ship.bells.open && ship.u.state === UNIT_STATE.ATTACK, 'the rack is still open');
  const left = ship.bells.count, hp = ship.u.partHp.rack;
  hit(ship.u, 'rack', 40);
  ok(ship.u.partHp.rack < hp, 'open bells can be hurt');
  hit(ship.u, 'rack', 9000);
  ok(fx('cook')[0]?.[1] === left && ship.cells[3].litAt > 0, 'a broken rack goes off with what is in it and lights the gas above');
  const other = go();
  hit(other.u, 'rack', 40);
  eq(other.u.partHp.rack, unitDef('evensong').zones.find(z => z.id === 'rack').hp * other.u.hpScale, 'closed shutters keep the bells');
}

// --- singers ------------------------------------------------------------------------------------------------------
{
  const ship = go();
  debug('ropes');
  const down = units.list().filter(u => u.motion?.kind === 'rope');
  ok(down.length >= 3, 'singers on cables');
  step(50);
  hit(ship.u, 'gondola', 9000);
  ok(fx('snap').length === 1 && until(() => !ship.singers.count, 8), 'without a gondola they fall');
  ok(down.every(u => !u.alive || u.hp < u.maxHp * 0.5), 'which hurts');
}

// --- gas: bullets make holes, fire goes through them ----------------------------------------------------------------
{
  const ship = go(), u = ship.u, cell = i => ship.cells[i], N = u.hpScale;
  for (let i = 0; i < 300; i++) hit(u, 'cell2', 30);
  ok(cell(1).leak === false && u.partHp.cell2 >= AIRSHIP.gas.floor * 1000 * N - 1, 'a rifle never brings a cell down');
  step(2);
  ok(cell(1).leak && !cell(1).litAt, 'it leaks');
  hit(u, 'cell1', 200 * N, 'explosive', 'rocket');
  ok(!cell(0).litAt, 'one rocket does not light a whole cell');
  for (const id of ['cell1', 'cell3']) for (let i = 0; i < 300; i++) hit(u, id, 30);
  step(2);
  hit(u, 'enginePF', 9000);
  ok(cell(1).litAt > 0, 'a burning engine lights the leak beside it: rifles are enough');
  ok(until(() => cell(0).litAt && cell(2).litAt, 6), 'fire runs from leak to leak');
  ok(!cell(3).litAt, 'and stops at a whole cell');
  const at = { x: u.x, z: u.z }, feared = units.spawn('acolyte', 0, 0, 0, { elite: false });
  ok(until(() => ship.phase === PHASE.SINK, 10), 'three cells are too many');
  eq(tricks.at(-1), ['h1', 'icarus'], 'the one who did it is told so');
  const [, joint, x, z, , ms, by] = fx('down')[0];
  ok(joint === 1 && by === 'h1' && ms === AIRSHIP.crash.ms, 'it breaks behind the bow');
  ok(Math.hypot(x - at.x, z - at.z) > 15, 'a burning bow makes it dive ahead');
  Object.assign(feared, { x, y: api.topY(x, z), z });
  stand(at.x - 60, 160);
  const kills = p.kills, before = world.getBlock(0, 0, 0);
  ok(until(() => mod.wreck, 12, () => Object.assign(feared, { x, z })), 'down');
  ok(Math.hypot(mod.wreck.x - x, mod.wreck.z - z) < 0.1, 'where it was announced');
  ok(!u.alive && p.kills > kills, 'the kill is counted');
  step(60 * 3);
  ok(!feared.alive && before === world.getBlock(0, 0, 0), 'it flattens its own people too');
  const { cells, ribs } = mod.wreck;
  ok(cells.length > 10 && cells.length <= AIRSHIP.wreck.ribs * 6 && ribs > 0, `${cells.length} blocks of cover`);
  ok(cells.every(([a, b, c]) => world.getBlock(a, b, c) === CORRUGATED_STEEL), 'they stand');
  eq(mod.snapshot().w.length, 6, 'late joiners see the wreck');
  const field = () => ['infantry', 'heavy'].map(kind => units.nav.field(kind));
  step(60 * 2); field(); step(60 * 7);
  const s = policy.lines.frontLine().def.spawns[1];
  for (const f of field()) ok(f?.cost[f.index(s.x + 8, s.z + 8)] < 1e8, 'the way to the post is open');
  mod.onWaveCleared(5, true);
  ok(until(() => !mod.wreck, AIRSHIP.wreck.keepS + 5), 'gone after the wave');
  ok(cells.every(([a, b, c]) => world.getBlock(a, b, c) !== CORRUGATED_STEEL) && fx('clear').length === 1, 'blocks and all');
}

// --- where it falls -------------------------------------------------------------------------------------------------
{
  const drop = cellNo => { const ship = go(); const from = { x: ship.u.x, z: ship.u.z, yaw: ship.u.yaw }; debug(`down_${cellNo}`); const [, , x, z] = fx('down')[0];
    return (x - from.x) * -Math.sin(from.yaw) + (z - from.z) * -Math.cos(from.yaw); };
  const bow = drop(1), middle = drop(3), stern = drop(5);
  ok(bow > middle + 10 && middle > stern + 10, `bow ${bow.toFixed(0)} m, middle ${middle.toFixed(0)} m, stern ${stern.toFixed(0)} m along its way`);
  until(() => !mod.ship, 12);
}

// --- engines ----------------------------------------------------------------------------------------------------------
{
  const ship = go(), u = ship.u;
  debug('enginePF'); debug('enginePA');
  let turned = 0, yaw = u.yaw;
  for (let i = 0; i < 60 * 40; i++) { step(1); turned += Math.atan2(Math.sin(u.yaw - yaw), Math.cos(u.yaw - yaw)); yaw = u.yaw; }
  ok(turned > Math.PI, 'with one side dead it goes round in circles');
  debug('engineSF'); debug('engineSA'); step(60 * 12);
  ok(ship.speed < 1.2, 'without engines it drifts');
}

// --- support calls ------------------------------------------------------------------------------------------------------
{
  let ship = go();
  const call = (kind, x, z) => policy.support.onAction(p, { type: 'call', id: kind, x, y: api.groundY(x, z), z, yaw: 64 });
  policy.economy.supply = 90000;
  policy.callsOf = () => Object.keys(SUPPORT_CALLS); // every call on one belt
  const u = ship.u;
  stand(u.x, u.z + 10);
  const emp = call('emp', Math.round(u.x), Math.round(u.z));
  ok(emp?.ok, `EMP ${emp?.reason}`);
  ok(until(() => ship.emp > 0, 12) && u.y > ship.level - 3, 'an EMP does not drop it');
  eq(ship.bells.count, 0, 'but every bell comes loose');
  ship = go();
  const at = mod.ship.over(mod.ship.u.x, mod.ship.u.z);
  ok(at && at.cell === 2, 'over the middle is the middle cell');
  const before = ship.u.hp;
  ok(overkill('airship').stopsBomb({ engine, policy, units, api, fx: api.fx }, p, ship.u.x, ship.u.z, { radius: 7, damage: 420, key: 'airstrike', style: 'airstrike' }) && ship.u.hp < before, 'bombs burst on the hull');
  policy.fx.push(['sup_beam', 1, ship.u.x, 30, ship.u.z, 12]);
  hit(ship.u, null, 3000, 'explosive', 'lance');
  ok(ship.cells[2].litAt > 0, 'the lance goes through a cell');
}

// --- the client, fed with the rows and the state of a whole flight -------------------------------------------------------
{
  const THREE = await import('../../public/js/vendor/three.module.js');
  const { UnitView } = await import('../../public/js/invasion/units/view.js');
  const { create: createClient } = await import('../../public/js/invasion/extras/airship/index.js');
  const { EXTRA_SOUNDS } = await import('../../public/js/invasion/audio/extras/index.js');
  const root = new THREE.Group(), view = new UnitView({ parent: root }), camera = new THREE.PerspectiveCamera(75, 1.6, 0.1, 900), sounds = new Set(), banners = [], emitted = new Set();
  const none = () => {}, fxStub = { registerStyle: none, emit: (kind, at) => { emitted.add(kind); assert.ok(at.every(Number.isFinite), `${kind} at ${at}`); }, shards: none, shake: none, shakeAt: none, explosion: none };
  let state = null;
  const ctx = { root, units: view, fx: fxStub, camera, selfId: 'h1', self: p, players: [{ id: 'h1', name: 'h1', x: p.x, z: p.z }], mapMeta: getMapMeta('longwatch'),
    getBlock: Object.assign((x, y, z) => world.getBlock(x, y, z), { groundField: () => world.groundField() }), announce: item => banners.push(item.title), get state() { return state; },
    groundAt: (x, y, z) => { for (let h = Math.floor(y + 1); h >= 0; h--) if (world.getBlock(Math.floor(x), h, Math.floor(z))) return h + 1; return y; },
    sound: (name, at) => { sounds.add(name); assert.ok(EXTRA_SOUNDS[name], `sound ${name}`); assert.ok(!at || at.every(Number.isFinite), `${name} at ${at}`); } };
  const client = createClient(ctx), drawn = () => { let n = 0; client.group.traverseVisible(o => { if (o.isMesh && (o.count ?? 1) > 0) n++; }); return n; };
  let sent = 0, clock = 0;
  const frame = seconds => { for (let i = 0; i < seconds * 20; i++) {
    step(3); clock += 50;
    // Rows go out after the units have moved, as snapshots and events do.
    view.ingest({ t: clock, rows: [...units.units.values()].map(encodeUnit) });
    const air = policy.extras.snapshot?.()?.airship ?? mod.snapshot();
    state = { front: policy.lines.front, x: air ? { airship: air } : {} };
    client.onState(state);
    for (const row of rows.slice(sent)) { if (row[0] === 'death') view.death(...row.slice(1, 7)); client.onEvent(row); }
    sent = rows.length;
    camera.position.set(p.x, p.y + 1.7, p.z); camera.updateMatrixWorld();
    view.update(0.05, { serverTime: clock, camera }); client.update(0.05);
  } };
  debug('clear'); if (mod.ship) units.kill(mod.ship.u, { silent: true });
  rows.length = 0; frame(1);
  eq(drawn(), 0, 'nothing is drawn without it');
  const ship = go(); sent = 0;
  stand(ship.post.x + 7, ship.post.z);
  p.takeDamage = () => false;
  frame(4);
  ok(drawn() > 0 && drawn() <= 5, `${drawn()} draw calls beside the hull`);
  {
    const { cell, bend } = client.ground.shadow, bends = [...bend.array].filter((_, i) => cell.array[i - i % 4 + 1] > -400);
    ok(bends.length > 20000 && bends.some(b => b > 0.05) && bends.every(b => Math.abs(b) <= 1.01), 'its shadow lies on the ground as it is drawn, also beside posts and walls');
  }
  debug('ropes'); debug('open'); debug('lampAft'); frame(7);
  ok(client.props.cables.length > 0 || sounds.has('airshipWinch'), 'cables');
  ok(client.props.falling.length > 0, 'bells fall');
  debug('fire_4'); debug('enginePF'); frame(8);
  debug('gondola'); debug('down_4'); frame(2);
  ok(client.strip && client.ground.shadow.mesh.visible, 'the ground it will hit is marked');
  frame(9.5);
  ok(client.hulk.on || client.props.wreck, 'the hull falls in on itself');
  frame(5);
  ok(!client.hulk.on && client.props.wreck?.rows.length > 20, 'the ribs stay');
  frame(1); mod.onWaveCleared(); frame(AIRSHIP.wreck.keepS + 4);
  ok(!client.props.wreck && drawn() === 0, `nothing is left: ${drawn()}`);
  for (const name of ['airshipVerse', 'airshipFall', 'airshipDong', 'airshipDying', 'airshipCrash', 'airshipIgnite']) ok(sounds.has(name), name);
  ok(banners.includes('EVENSONG') && banners.some(text => /COMING DOWN/.test(text)) && emitted.has('fire'), 'banners and fire');
  client.dispose(); view.dispose();
}

policy.reset?.();
eq(units.lastError, null, 'no behavior threw');
eq(policy.extras.lastError, null, 'no hook threw');
ok(CELLS === 5 && wreckFeet(0, 0, 0, 1).length === AIRSHIP.wreck.ribs * 2 && UNIT_DEFS.at(-1) !== undefined, 'shapes');
console.log(`invasion airship: ${checks} checks passed`);
process.exit(0);
