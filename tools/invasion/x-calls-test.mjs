// The four extra support calls on a synthetic map, through the real engine: BELL DROP (impact, toll, cover, rings,
// burst), FREIGHT 404 (rails over a ditch, thrown machines, soldiers unharmed, a giant derails it), DECOY REGIMENT
// (targets, punctures, the charge), HORNETS (parts, blindness, flyers), plus the hotbar pages and what it all costs.
//   node tools/invasion/x-calls-test.mjs
import assert from 'node:assert/strict';
import { GameEngine } from '../../server/game.js';
import { TICK_MS } from '../../server/protocol/admission.js';
import { METAL, PLANK } from '../../shared/world/blocks.js';
import { formatInvasionAction, parseInvasionAction } from '../../shared/invasion/actions.js';
import { BELL, BELL_CELLS, CALLS_PER_PAGE, DECOY_TANK, FREIGHT, HORNETS, LAUNCHES, callPages, freightRunMs } from '../../shared/invasion/extras/calls.js';
import { SUPPORT_CALLS } from '../../shared/invasion/rules.js';
import * as THREE from '../../public/js/vendor/three.module.js';

let checks = 0;
const ok = (value, message) => { assert.ok(value, message); checks++; };
const eq = (actual, expected, message) => { assert.deepEqual(actual, expected, message); checks++; };

const SX = 420, SY = 48, SZ = 120, GROUND = 2;
const spot = (x, z) => ({ x: x + 0.5, y: GROUND, z: z + 0.5 });
const ring = (x, z) => Array.from({ length: 8 }, (_, i) => ({ ...spot(x + i, z), yaw: 0 }));
const lineRow = (n, flag, x) => ({
  n, name: `LINE ${n}`, flag, post: { ...spot(x, 60), radius: 12 },
  buildZone: { x0: x, z0: 20, x1: x + 70, z1: 100 },
  spawns: [{ side: 'center', x: x + 100, z: 52, w: 16, d: 14 }],
  deploy: ring(x - 25, 60), airEntry: [{ x: x + 110, y: 26, z: 60 }], vehiclePads: [],
});
const flagRow = (id, x) => ({ id, name: `Flag ${id}`, ...spot(x, 60), radius: 12, home: 'alpha', spawns: ring(x - 25, 60) });
const mapMeta = {
  id: 'longwatch', dimensions: { sx: SX, sy: SY, sz: SZ },
  spawns: { conquest: { alpha: ring(30, 60), bravo: ring(400, 60) } },
  invasion: { lines: [lineRow(1, 'E', 290), lineRow(2, 'D', 180)], forge: null },
  conquest: { version: 2, bases: {}, combatArea: { minX: 2, maxX: SX - 2, minZ: 2, maxZ: SZ - 2 }, vehicleSpawns: [],
    flags: [flagRow('D', 180), flagRow('E', 290)] },
};

const cells = new Uint8Array(SX * SY * SZ);
const index = (x, y, z) => (y * SZ + z) * SX + x;
for (let x = 0; x < SX; x++) for (let z = 0; z < SZ; z++) for (let y = 0; y < GROUND; y++) cells[index(x, y, z)] = 1;
const world = {
  dimensions: { sx: SX, sy: SY, sz: SZ },
  getBlock(x, y, z) {
    if (x < 0 || z < 0 || x >= SX || z >= SZ || y < 0) return 1;
    return y >= SY ? 0 : cells[index(x, y, z)];
  },
  setBlock(x, y, z, id) {
    if (x < 0 || z < 0 || x >= SX || z >= SZ || y < 0 || y >= SY) return false;
    cells[index(x, y, z)] = id;
    return true;
  },
  findSpawns: () => [spot(20, 20)],
};

const events = [];
let last = null;
const game = new GameEngine({ mode: 'conquest', conquestVariant: 'invasion', mapMeta, world,
  broadcast: snap => { events.push(...snap.events); last = snap; } });
const policy = game.mode.policy, units = policy.units;
policy.waves.step = () => null;
policy.lines.step = () => {};

// The client's side of the four calls runs along with every scene below, on the game's clock.
const wall = performance.now.bind(performance);
const canvas = { width: 0, height: 0, getContext: () => new Proxy({}, { get: () => () => {}, set: () => true }) };
const heard = new Set(), drawn = new Set();
globalThis.document = { createElement: () => canvas };
performance.now = () => game.now;
const { create: createSupport } = await import('../../public/js/invasion/support/index.js');
const { create: createExtra } = await import('../../public/js/invasion/extras/calls/index.js');
const { EXTRA_SOUNDS } = await import('../../public/js/invasion/audio/extras/index.js');
const stage = new THREE.Group(), effects = new Set(), client = { THREE, root: stage, camera: new THREE.PerspectiveCamera(), selfId: 'nobody', players: [],
  fx: new Proxy({}, { get: (_, name) => (...args) => { effects.add(name); for (const a of args.flat()) if (typeof a === 'number') assert.ok(Number.isFinite(a), `ctx.fx.${String(name)} got ${a}`); } }),
  units: { get: n => { const u = units.units.get(n); return u && Object.assign(u, { visible: true }); } }, groundAt: () => GROUND, serverTime: () => game.now + clockError, get snapshot() { return { serverNow: game.now }; }, sound: name => heard.add(name) };
client.camera.position.set(300, 6, 40);
globalThis.document = undefined;
const views = [createSupport(client), createExtra(client)];
let clockError = 0, shown = 0, clientMs = 0, frames = 0, peak = 0;
const show = () => {
  globalThis.document = { createElement: () => canvas };
  const from = wall();
  for (; shown < events.length; shown++) if (events[shown].kind === 'inv_fx') for (const row of events[shown].list) for (const v of views) v.onEvent?.(row);
  if (last) for (const v of views) v.onState?.(last.match?.conquest?.invasion ?? policy.wire?.());
  for (const v of views) v.update?.(TICK_MS / 1000, {});
  clientMs += wall() - from; frames++;
  globalThis.document = undefined;
  let calls = 0;
  stage.traverse(o => { if (o.name) drawn.add(o.name); if (o.isMesh) { calls++; assert.ok(Number.isFinite(o.position.x + o.position.y + o.position.z + o.rotation.x + o.scale.x), 'a mesh went to NaN'); } });
  peak = Math.max(peak, calls);
};
const run = ms => { for (let t = 0; t < ms - 1e-6; t += TICK_MS) { game.step(TICK_MS); show(); } };
const fx = kind => events.filter(e => e.kind === 'inv_fx').flatMap(e => e.list).filter(row => row[0] === kind);
const soldier = (id, x, z) => {
  game.addClient(id, id);
  const p = game.entities.get(id);
  Object.assign(p, { x, y: GROUND, z, vx: 0, vy: 0, vz: 0, hp: 100, state: 'alive', spawnProtected: false, spawnProtectedUntil: 0, lastDamage: null });
  return p;
};
// A unit whose behavior only counts how often it was allowed to think.
const dummy = (type, x, z, y = GROUND) => {
  const u = units.spawn(type, x, y, z, { force: true });
  u.behavior = { thought: 0, update() { this.data.thought++; }, data: u.data };
  u.data.thought = 0;
  return u;
};
const clear = () => { for (const u of units.list()) units.kill(u, { silent: true }); };
const call = (id, x, z, yaw = 0) => policy.invasionAction(caller, { type: 'call', id, x, y: GROUND, z, yaw });
const rowsOf = id => last.match.conquest.invasion.calls[id].active;


run(100);
const caller = soldier('c1', 200.5, 60.5);
const place = (id, x, z, turn = 0) => policy.support.place(caller, id, x + 0.5, z + 0.5, turn);
const delay = id => SUPPORT_CALLS[id].delayMs + 60;
const tricks = [];
const overkill = policy.extras.module('overkill');
overkill.api = { ...(overkill.api ?? {}), trick: (id, trick) => tricks.push([id, trick]) };

// --- catalog, price, wire ----------------------------------------------------------------------
{
  eq(callPages(Object.keys(SUPPORT_CALLS)).map(p => p.length), [CALLS_PER_PAGE, 4], 'two pages');
  eq(callPages(Object.keys(SUPPORT_CALLS))[1], [...LAUNCHES], 'the extra calls are the second page');
  policy.economy.set(20000);
  for (const id of LAUNCHES) {
    const action = { type: 'call', id, x: 300, y: 2, z: 20, yaw: 192 };
    eq(parseInvasionAction(formatInvasionAction(action)), action, `${id} travels over the wire`);
    const before = policy.economy.supply;
    ok(call(id, 300, 30, 192).ok, `${id} accepted`);
    eq(before - policy.economy.supply, SUPPORT_CALLS[id].cost, 'and paid');
    eq(call(id, 300, 30, 192).reason, 'cooldown', 'and on cooldown');
  }
  // A new match forgets what was ordered.
  policy.support.reset();
  eq(place('constructor', 300, 30).reason, 'call', 'only real calls');
}

// --- bell drop ---------------------------------------------------------------------------------
{
  const wall = policy.structures.place('wall', { x: 300, y: GROUND, z: 57 }, 0, null, { free: true, instant: true });
  const under = [0, 1, 2, 3, 4, 5].map(i => dummy('acolyte', 298.5 + i, 61.5)), abbot = dummy('abbot', 312.5, 60.5), near = dummy('warden', 285.5, 60.5);
  const friend = soldier('f1', 301.5, 60.5)
  place('bell', 300, 60);
  run(delay('bell'));
  eq(fx('sup_bell').length, 1, 'the bell is down');
  ok(under.every(u => !u.alive), 'nothing under it lives');
  eq([friend.hp, friend.state], [100, 'alive'], 'a soldier under it is not hurt');
  ok(Math.hypot(friend.vx, friend.vz) > 5, 'but swept aside');
  ok(wall.ok && !(wall.structure.hp >= wall.structure.maxHp), 'own walls are');
  ok(near.stateUntil > game.now + 1500 && abbot.stateUntil < game.now + 1500, 'the toll staggers, a giant only briefly');
  eq(tricks.at(-1), ['c1', 'bellhop'], 'the trick is reported');
  // The abbot's core is closed plating while it walks; the toll holds it open.
  const hit = u => { const before = u.hp; u.body.markHit('core', null, 'small'); u.body.takeDamage(10, false, caller, 'rifle'); return before - u.hp; };
  abbot.state = 1;
  const open = hit(abbot);
  abbot.data._baredUntil = 0;
  ok(open > hit(abbot) * 3, `a weak point is open while the toll rings (${open})`);
  run(700);
  const at = ([dx, dy, dz]) => world.getBlock(300 + dx, GROUND + dy, 60 + dz);
  ok(BELL_CELLS.every(c => at(c) === METAL), 'it is cover');
  // Something big: it rings, holes close again, and after seven knocks it bursts.
  policy.onBlast([303, 4, 60], { key: 'grenade', radius: 1.5, ownerId: 'c1' });
  run(2300);
  eq(fx('sup_toll').length, 1, 'a grenade is too small');
  world.setBlock(300, GROUND + 1, 61, 0);
  for (let i = 1; i <= BELL.ring.max; i++) {
    policy.onBlast([303, 4, 60], { key: 'choir_shell', radius: 5, ownerId: 'choir:1' });
    run(100);
    eq(fx('sup_toll').length, 1 + i, `knock ${i} rings it`);
    if (i === 1) { eq(rowsOf('bell')[0].slice(5, 6), [1], 'late joiners get the row'); run(500); eq(at([0, 1, 1]), METAL, 'the hole is closed'); }
    if (i < BELL.ring.max) run(BELL.ring.gapMs);
  }
  run(900);
  ok(fx('sup_bellx').length === 1 && !rowsOf('bell') && BELL_CELLS.every(c => at(c) === 0), 'then it bursts and takes its cover along');
  clear();
}

// --- freight 404 -------------------------------------------------------------------------------
{
  // Along +X through z 60, over a ditch six deep and through a plank wall.
  for (let x = 318; x < 324; x++) for (let z = 40; z < 80; z++) for (let y = 1; y < GROUND; y++) world.setBlock(x, y, z, 0);
  for (let z = 57; z < 64; z++) for (let y = 0; y < 4; y++) world.setBlock(280, GROUND + y, z, PLANK);
  const line = Array.from({ length: 12 }, (_, i) => dummy('acolyte', 286.5 + i * 2, 60.5 + (i % 3 - 1)));
  const heavy = dummy('abbot', 326.5, 61.5), beside = dummy('acolyte', 300.5, 68.5), flyer = dummy('moth', 300.5, 60.5, GROUND + 9);
  const friend = soldier('f1', 296.5, 60.5);
  friend.hp = 5;
  const wall = policy.structures.place('wall', { x: 340, y: GROUND, z: 60 }, 1, null, { free: true, instant: true });
  place('freight', 300, 60, 192);
  run(delay('freight'));
  const rails = fx('sup_rails').at(-1);
  eq([rails[2], rails[4]], [244.5, 356.5], 'the line runs 112 m along the heading');
  eq(rails[7].length, 2 * FREIGHT.half / FREIGHT.step + 1, 'heights every four metres');
  ok(rails[7].every(y => y >= GROUND - 1 && y <= GROUND), 'the rails bridge the ditch');
  ok(rowsOf('freight')?.length === 1, 'late joiners get the row');
  run(FREIGHT.late.maxMs + freightRunMs(112) + 3000);
  ok(line.every(u => !u.alive), 'nothing light on the line lives');
  ok(fx('sup_fling').length >= 3, 'some of it flew first');
  ok(heavy.alive && heavy.hp < heavy.maxHp - 1000, 'a siege hull is rammed, not stopped');
  ok(beside.alive && beside.hp === beside.maxHp && flyer.alive, 'what stands beside or flies over is not touched');
  eq([friend.state, friend.hp >= 1], ['alive', true], 'a soldier on the track lives, whatever he had left');
  ok(fx('sup_bonk').some(row => row[2] === 'f1'), 'and is told');
  ok(Math.abs(friend.z - 60.5) > 4, `he lands well clear of it (${Math.abs(friend.z - 60.5).toFixed(1)} m)`);
  eq(world.getBlock(280, GROUND + 1, 60), 0, 'the plank wall is open');
  const s = policy.structures.list().find(v => v.x === 340);
  ok(s && s.hp < s.maxHp && s.hp > 0, 'the own wall on the line is damaged, not gone');
  ok(tricks.some(t => t[1] === 'express'), 'the trick is reported');
  ok(!rowsOf('freight'), 'and it is gone');
  clear();
  // A giant on the line is the end of the train.
  const giant = dummy('basilica', 320.5, 60.5), behind = dummy('acolyte', 345.5, 60.5);
  place('freight', 300, 60, 192);
  run(delay('freight') + FREIGHT.late.maxMs + 5000);
  ok(fx('sup_derail').length === 1 && giant.hp < giant.maxHp - 2500, 'a giant derails it and feels it');
  ok(behind.alive && !rowsOf('freight'), 'what stood behind the giant did not meet it');
  clear();
  // One that walks into its side does not stop it.
  const late = dummy('basilica', 285.5, 80.5);
  let worstLag = 0;
  place('freight', 300, 60, 192);
  // The client's estimate of the server clock may run ahead (a server that cannot keep its tick rate): the train must not.
  clockError = 1500;
  for (let i = 0; i < 1200 && !(late.hp < late.maxHp); i++) {
    run(TICK_MS);
    const row = rowsOf('freight')?.[0];
    if (row && (game.now - row[5]) / 1000 * FREIGHT.speed > 75) late.z = 60.5;
    const drawn = stage.children[0].children.find(o => o.name === 'invasion-freight')?.children[2], head = row ? (game.now - row[5]) / 1000 * FREIGHT.speed : 0;
    if (head > 30 && head < 90) worstLag = Math.max(worstLag, Math.abs(drawn.position.x - (row[1] + head - 4.7)));
  }
  ok(late.hp < late.maxHp && fx('sup_derail').length === 1, 'a giant that walks into the side of the train takes the blow and the train goes on');
  ok(worstLag > 0 && worstLag < 6, `the train is drawn where it hits (off by ${worstLag.toFixed(1)} m)`);
  clockError = 0;
  run(6000);
  clear();
}

// --- decoy regiment ----------------------------------------------------------------------------
{
  Object.assign(game.entities.get('f1'), { x: 150.5, y: GROUND, z: 60.5, hp: 100, vx: 0, vy: 0, vz: 0 });
  const seer = dummy('warden', 330.5, 60.5);
  const real = soldier('f2', 312.5, 60.5);
  place('decoys', 300, 60, 192);
  run(delay('decoys') + 1100);
  eq(units.bait.length, 11, 'ten soldiers and a tank stand');
  const seen = units.api.findEnemy(seer, { range: 60 });
  ok(seen?.id.startsWith('decoy:'), 'a machine takes one for a nearer soldier');
  const shots = n => { for (let i = 0; i < n; i++) { seer.data._enemy = null; const t = units.api.findEnemy(seer, { range: 60 }); if (t) units.api.hitscan(seer, { to: [t.x, t.y + 1.1, t.z], damage: 10 }); run(260); } };
  shots(4);
  ok(fx('sup_pop').length === 1 && fx('sup_poke').length === 3, 'four punctures and it takes off');
  eq(real.hp, 100, 'the soldier next to it is not shot');
  ok(rowsOf('decoys')[0][6] > 0, 'late joiners know what is gone');
  // Enough of them around the tank.
  const mob = [0, 1, 2, 3, 4].map(i => dummy('acolyte', 298.5 + i, 63.5));
  run(1700);
  ok(fx('sup_decoytank').length === 1 && mob.every(u => !u.alive), 'the tank goes off among them');
  ok(units.bait.length === 0 && !rowsOf('decoys') && real.hp === 100, 'and that was the regiment');
  clear();
}

// --- hornets -----------------------------------------------------------------------------------
{
  const moths = [0, 1, 2].map(i => dummy('moth', 296.5 + i * 4, 66.5, GROUND + 8)), stilt = dummy('stilt', 312.5, 60.5), far = dummy('acolyte', 395.5, 60.5);
  Object.assign(game.entities.get('f2'), { x: 306.5, z: 60.5 });
  place('hornets', 300, 60);
  run(delay('hornets') + HORNETS.openMs + 1500);
  const row = rowsOf('hornets')[0];
  eq(row[6].length, HORNETS.packs * 5, 'six packs in the row');
  ok(moths.filter(u => u.alive).length < 3 || moths.some(u => u.parts), 'they go for flyers first');
  run(4500);
  ok(stilt.parts !== 0 || !stilt.alive || Object.values(stilt.partHp).some(hp => hp < 400), 'then for joints');
  const busy = [...units.units.values()].find(u => u.data._blindUntil > game.now);
  ok(busy && units.api.findEnemy(busy, { range: 60 }) === null, 'a machine with hornets in its sensors sees nobody');
  run(HORNETS.lifeMs);
  ok(fx('sup_hivex').length === 1 && !rowsOf('hornets') && far.hp === far.maxHp, 'and then they are used up');
  clear();
}

// --- debug, reset, cost ------------------------------------------------------------------------
{
  for (const id of LAUNCHES) ok(policy.extras.debug(`calls_${id}`, caller).ok, `inv:debug:x:calls_${id}`);
  eq(policy.extras.debug('calls_lance', caller).ok, false, 'only its own calls');
  for (let i = 0; i < 110; i++) dummy(i % 5 ? 'acolyte' : 'warden', 160.5 + i % 40, 30.5 + (i * 7) % 60);
  let spent = 0, steps = 0;
  const step = policy.support.tick;
  policy.support.tick = dt => { const t = wall(); step.call(policy.support, dt); spent += wall() - t; steps++; };
  run(9000);
  policy.support.tick = step;
  ok(spent / steps < 0.6, `all four at once among 114 machines cost ${(spent / steps).toFixed(3)} ms a tick`);
  policy.support.reset();
  ok(units.bait.length === 0 && !world.getBlock(200, GROUND + 1, 36), 'a new match starts without them');
  // --- the client that watched all of it ---
  for (const name of ['invasion-bell', 'invasion-freight', 'invasion-decoys', 'invasion-hornets']) ok(drawn.has(name), `${name} was drawn`);
  for (const name of heard) ok(name in EXTRA_SOUNDS || name === 'whistle', `${name} is a recipe`);
  const { Kit } = await import('../../public/js/invasion/audio/mixer.js');
  const fin = v => assert.ok(Number.isFinite(v)), param = () => ({ setValueAtTime: fin, linearRampToValueAtTime: fin, exponentialRampToValueAtTime: v => assert.ok(v > 0) });
  const node = () => ({ connect: x => x, start: fin, stop: fin, gain: param(), frequency: param(), Q: param(), detune: param(), playbackRate: param() });
  const audio = { sampleRate: 48000, createGain: node, createBiquadFilter: node, createOscillator: node, createBufferSource: node };
  for (const [name, recipe] of Object.entries(EXTRA_SOUNDS)) if (name.startsWith('calls')) {
    const kit = new Kit(audio, {}, node(), 0, () => 0.5);
    recipe(name === 'callsRing' ? 7 : 2)(kit);
    ok(kit.end > 0.05 && kit.end < 9, `${name} lasts ${kit.end.toFixed(2)} s`);
  }
  ok(heard.size > 16, `sounds asked for: ${[...heard].join(' ')}`);
  views[0].onState(null);
  let left = 0;
  stage.traverse(o => { if (o.isMesh && /bell|freight|decoys|hornets/.test(o.parent?.name ?? '')) left++; });
  eq(left, 0, 'nothing of them stays in the scene');
  console.log(`client: ${(clientMs / frames).toFixed(3)} ms a frame, at most ${peak} meshes at once; fx used: ${[...effects].join(' ')}`);
  console.log(`x-calls-test: ${checks} checks, ${(spent / steps).toFixed(3)} ms per tick with everything running`);
}
eq(units.errors, 0, 'no behavior failed');
eq(policy.extras.lastError, null, 'no extra failed');
process.exit(0);
