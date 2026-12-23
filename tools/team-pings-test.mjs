// Team pings (docs/pings.md): what a tap resolves to, who may ping and who gets
// the row (the simulation, then the lobby's own frames), the bots' answer, and
// the client's keys, rose, marks and feed lines on a fake DOM.
//
//   node tools/team-pings-test.mjs
import assert from 'node:assert/strict';
import { installFakeDom, isShown } from './lib/conquest-ui-dom.mjs';
import { GameEngine } from '../server/game.js';
import { LobbyManager } from '../server/lobby.js';
import { parsePing } from '../server/protocol/admission.js';
import { MODE_IDS } from '../shared/modes.js';
import { PING_KINDS, PING_LABELS, PING_ROSES, PING_RULES, hasPings, readPings } from '../shared/pings.js';
import { getMapMeta } from '../shared/worlddata.js';

/* ------------------------------------------------------------ the message */
assert.deepEqual(MODE_IDS.filter(hasPings), ['tdm', 'snd', 'bastion'], 'Conquest, Titanfall and TTT stay as they are');
for (const rose of Object.values(PING_ROSES)) {
  assert.ok(rose.length <= 6 && rose.every(kind => PING_KINDS.includes(kind) && PING_LABELS[kind]), 'at most six known calls');
}
assert.deepEqual(parsePing({ t: 'teamPing' }), { call: null });
assert.deepEqual(parsePing({ t: 'teamPing', call: 'help' }), { call: 'help' });
for (const bad of [null, [], { t: 'ping' }, { t: 'teamPing', call: 'nuke' }, { t: 'teamPing', call: 1 }, { t: 'teamPing', x: 3 },
  { t: 'teamPing', call: 'yes', x: 3 }]) assert.equal(parsePing(bad), null, `refused: ${JSON.stringify(bad)}`);

/* --------------------------------------------------------- the simulation */
// Everyone stands in the open air over the map, so only what a check builds is in the way.
function arena(mode, map, ids) {
  const engine = new GameEngine({ mode, mapMeta: getMapMeta(map) });
  for (const id of ids) engine.addClient(id, id.toUpperCase());
  const team = id => engine.mode.teamFor(id);
  const put = (id, x, y, z, yaw = 0, pitch = 0) => Object.assign(engine.entities.get(id), { x, y, z, yaw, pitch });
  const rows = id => readPings(engine.mode.pings.frameFor(id));
  const later = ms => { engine.now += ms; engine.mode.pings.tick(); };
  return { engine, team, put, rows, later, pings: engine.mode.pings, ping: (id, call = null) => engine.teamPing(id, { call }) };
}

{
  const { engine, team, put, rows, later, ping } = arena('tdm', 'foundry', ['a', 'b', 'c', 'd']);
  const mate = ['b', 'c', 'd'].find(id => team(id) === team('a'));
  const [foe, other] = ['b', 'c', 'd'].filter(id => team(id) !== team('a'));
  const SKY = 33;
  put('a', 40.5, SKY, 60.5);
  put(mate, 60.5, SKY, 60.5);
  put(foe, 40.5, SKY, 40.5);      // 20 m straight ahead (yaw 0 faces -Z)
  put(other, 70.5, SKY, 80.5);
  assert.equal(engine.solidAt(40, SKY, 50) > 0, false, 'open air between them');

  assert.equal(rows('a').length, 0);
  assert.equal(engine.mode.pings.frameFor('a'), null, 'no frame before the first ping');
  assert.equal(ping('a'), true);
  const [seen] = rows(mate);
  assert.deepEqual([seen.kind, seen.by, seen.at, seen.left], ['enemy', 'a', { x: 40.5, y: SKY, z: 40.5 }, PING_RULES.markMs], 'the mate reads where the enemy stands');
  assert.equal(rows('a').length, 1, 'and so does the sender');
  assert.equal(engine.mode.pings.frameFor(foe), null, 'the enemy team gets no frame at all');
  assert.equal(engine.mode.pings.frameFor(mate), null, 'an unchanged list is not sent again');
  const frame = JSON.stringify([...engine.mode.pings.marks.values()].map(p => p.at));
  put(foe, 50.5, SKY, 40.5);
  later(100);
  assert.equal(JSON.stringify([...engine.mode.pings.marks.values()].map(p => p.at)), frame, 'the mark never follows the enemy');
  assert.equal(ping('a'), false, 'cooldown');

  // Out of the crosshair, behind a wall, in smoke: no enemy, only the place the ray ends on (or nothing).
  later(PING_RULES.burstMs);
  put('a', 40.5, SKY, 60.5, 0, 1);
  assert.equal(ping('a'), false, 'an empty sky is no place');
  put('a', 40.5, SKY, 60.5);
  put(foe, 40.5, SKY, 40.5);
  for (let x = 38; x <= 43; x++) for (let y = SKY; y < SKY + 4; y++) engine.world.setBlock(x, y, 50, 1);
  assert.equal(ping('a'), true);
  assert.deepEqual([rows(mate)[0].kind, Math.round(rows('a').at(-1)?.at.z ?? 0)], ['place', 51], 'a wall hides the enemy: the wall is pinged');
  for (let x = 38; x <= 43; x++) for (let y = SKY; y < SKY + 4; y++) engine.world.setBlock(x, y, 50, 0);
  later(1000);
  const smoke = engine.projectiles.smoke, clear = smoke.blocksSight;
  smoke.blocksSight = () => true;
  assert.equal(ping('a'), true);
  assert.equal(rows(mate)[0].kind, 'place', 'smoke hides the enemy');
  smoke.blocksSight = clear;
  later(PING_RULES.burstMs);

  // One mark per player; the rose; the burst limit.
  assert.equal(ping('a', 'help'), true);
  assert.deepEqual(engine.mode.pings.frameFor(mate).l.map(row => PING_KINDS[row[1]]), ['help'], 'a new mark replaces the old one');
  later(1000);
  assert.equal(ping('a', 'yes'), true);
  assert.deepEqual(rows(mate).map(p => [p.kind, p.at !== null]), [['help', true], ['yes', false]], 'an answer has no place and leaves the mark alone');
  assert.equal(ping('a', 'repair'), false, 'only the calls of this mode');
  later(1000);
  assert.equal(ping('a', 'no'), true);
  later(1000);
  assert.equal(ping('a', 'yes'), true);
  later(1000);
  assert.equal(ping('a', 'yes'), false, 'at most four in eight seconds');
  // The fallen neither ping nor keep calling for help.
  engine.entities.get('a').state = 'dead';
  later(PING_RULES.burstMs);
  assert.equal(rows(mate).length, 0, 'gone from the list');
  assert.equal(ping('a', 'yes'), false, 'the dead cannot ping');
  engine.entities.get('a').state = 'alive';
  assert.equal(ping('a', 'help'), true);
  engine.removeClient('a');
  assert.equal(rows(mate).length, 0, 'a leaver takes their mark along');
  engine.stop();
}

// Search and Destroy: the bomb on the ground, a site by its letter, the dead, and the end of the round.
{
  const { engine, put, rows, later, ping } = arena('snd', 'foundry', ['a', 'b', 'c', 'd']);
  const policy = engine.mode.policy;
  while (policy.phase === 'prep') engine.step(50);
  const me = [...engine.entities.keys()].find(id => policy.roleFor(engine.entities.get(id)) === 'attackers');
  const site = policy.mapMeta.sites.find(s => s.id === 'A'), x = (site.minX + site.maxX) / 2, z = (site.minZ + site.maxZ) / 2;
  for (const id of engine.entities.keys()) if (id !== me) put(id, 5.5, 60, 5.5);
  put(me, x, site.y + 4, z, 0, -Math.PI / 2 + 0.01);
  assert.equal(ping(me), true);
  assert.deepEqual([rows(me)[0].kind, rows(me).length], ['site', 0], 'looking down on a site');
  assert.equal([...engine.mode.pings.marks.values()][0].note, 'A');
  later(1000);
  Object.assign(policy.bomb, { state: 'dropped', carrierId: null, unassigned: false, x, y: site.y + 1, z });
  assert.equal(ping(me), true);
  assert.equal(rows(me)[0].kind, 'bomb', 'the dropped bomb comes before the floor under it');
  later(1000);
  Object.assign(policy.bomb, { state: 'carried', carrierId: 'nobody', x: null, y: null, z: null });
  assert.equal(ping(me), true);
  assert.equal(rows(me)[0].kind, 'site', 'a carried bomb is never pinged');
  later(1000);
  engine.entities.get(me).state = 'dead';
  assert.equal(ping(me), false, 'the dead give the living nothing');
  policy.phase = 'post';
  later(16);
  assert.equal(engine.mode.pings.marks.size, 0, 'a decided round clears the marks');
  engine.stop();
}

// Bots: the nearest two walk to a call close by, never off the bomb, and only until they are there.
{
  const { engine, team, put, later, ping } = arena('tdm', 'foundry', ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h']);
  const mates = [...engine.entities.keys()].filter(id => id !== 'a' && team(id) === team('a'));
  put('a', 40.5, 33, 60.5);
  mates.forEach((id, i) => { engine.entities.get(id).bot = true; put(id, 40.5 + 10 * (i + 1), 33, 60.5); });
  assert.equal(engine.mode.botGoal(mates[0]).kind, 'fight');
  assert.equal(ping('a', 'help'), true);
  assert.deepEqual(mates.map(id => engine.mode.botGoal(id).kind), ['answerPing', 'answerPing', 'fight']);
  put(mates[0], 42.5, 33, 60.5);
  assert.equal(engine.mode.botGoal(mates[0]).kind, 'fight', 'there: back to the fight');
  assert.equal(engine.mode.pings.botGoal(mates[1], { kind: 'plant' }), null, 'the bomb comes first');
  later(PING_RULES.helpMs);
  assert.equal(engine.mode.botGoal(mates[1]).kind, 'fight');
  engine.stop();
}

/* --------------------------------------------------------- the lobby's wire */
{
  const inbox = new Map();
  const manager = new LobbyManager({ sendJson: (meta, obj) => { if (obj.t === 'pings') inbox.get(meta.id).push(obj); return true; }, sendFrame() {}, closeClient() {} });
  const metas = ['h1', 'h2', 'h3'].map(id => { inbox.set(id, []); return { id }; });
  assert.equal(await manager.create(metas[0], 'One', 0, 'bastion'), true);
  assert.equal(await manager.join(metas[1], 'Two', metas[0].room.code), true);
  const room = metas[0].room;
  assert.equal(manager.teamPing(metas[0], { call: 'yes' }), false, 'not before the match');
  for (const meta of metas.slice(0, 2)) manager.ready(meta, true);
  assert.equal(manager.start(metas[0]), true);
  room.engine.stop();
  assert.equal(manager.teamPing(metas[0], null), false, 'a refused message');
  assert.equal(manager.teamPing(metas[0], { call: 'repair' }) || manager.teamPing(metas[0], { call: 'yes' }), true);
  assert.equal(manager.teamPing(metas[0], { call: 'yes' }), false, 'the arrival gap');
  room.engine.step(1000 / 60);
  assert.deepEqual([inbox.get('h1').length, inbox.get('h2').length], [1, 1], 'one frame each after the tick');
  room.engine.step(1000 / 60);
  assert.equal(inbox.get('h2').length, 1, 'and none while nothing changes');
  manager.stop();
}

/* -------------------------------------------------------------- the client */
const dom = installFakeDom({ width: 1440, height: 900 });
const { TeamPingsHud } = await import('../public/js/ui/team-pings.js');
const { cameraPose } = await import('../public/js/ui/conquest/projection.js');
const { defaultKeybindings, KEYBINDING_ACTIONS } = await import('../public/js/keybindings.js');
const { CONQUEST_TOUCH_EVENT, visibleTouchActions } = await import('../public/js/engine/touch-controls.js');
{
  assert.equal(TeamPingsHud.create(dom.document.body, { mode: 'ttt' }), null);
  assert.equal(TeamPingsHud.create(dom.document.body, { mode: 'conquest' }), null);
  const sent = [], lines = [], captures = [];
  let sounds = 0, receive = null, live = true;
  const hud = TeamPingsHud.create(dom.document.body, { mode: 'tdm', eventTarget: dom.window, inputEnabled: () => live, selfId: () => 'me',
    subscribe: handler => { receive = handler; return () => { receive = null; }; }, onPing: call => sent.push(call),
    onCapture: capture => captures.push(capture), onLine: line => lines.push(line), onSound: () => { sounds++; }, positionOf: () => ({ x: 0, y: 0, z: -30 }) });
  const camera = cameraPose({ x: 0, y: 1.6, z: 0, yaw: 0, pitch: 0, aspect: 1.6 });
  const frame = (extra = {}) => hud.update({ camera, alive: true, width: 1440, height: 900, ...extra });
  const press = (code, type) => dom.window.dispatchEvent({ type, code, key: code, repeat: false, target: dom.document.body });
  const [spot] = defaultKeybindings().spot, [rose] = defaultKeybindings().commRose;
  for (const id of ['spot', 'commRose']) assert.ok(!KEYBINDING_ACTIONS.find(action => action.id === id).label.endsWith('(Conquest)'), 'the label no longer says Conquest only');

  press(spot, 'keydown');
  assert.deepEqual(sent, [], 'not before the player is alive');
  frame();
  press(spot, 'keydown');
  press(rose, 'keydown');
  assert.ok(hud.rose.open && hud.rose.labels.length === 6);
  captures.at(-1).move(0, -70);
  press(rose, 'keyup');
  assert.deepEqual(sent, [null, 'enemy'], 'a tap for the crosshair, a pick from the rose');
  assert.equal(captures.at(-1), null, 'the aim comes back');
  hud.padInput({ pressed: { buy: true }, held: { buy: true } });
  hud.padInput({ pressed: {}, held: {} });
  hud.padInput({ pressed: { buy: true }, held: { buy: true }, blocked: true });
  hud.padInput({ pressed: {}, held: {} });
  assert.deepEqual(sent.slice(2), [null], 'a D-pad tap pings, unless the button opens the armory');
  dom.window.dispatchEvent({ type: CONQUEST_TOUCH_EVENT, detail: { action: 'spot' } });
  dom.window.dispatchEvent({ type: CONQUEST_TOUCH_EVENT, detail: { action: 'comms' } });
  assert.ok(sent.length === 4 && hud.rose.open && hud.rose.mode === 'tap');
  live = false;
  frame();
  assert.ok(!hud.rose.open, 'a menu closes the rose');
  live = true;
  const touch = visibleTouchActions({ alive: true, pings: true });
  assert.deepEqual(['spot', 'comms', 'bigMap'].map(action => touch.has(action)), [true, true, false]);

  const kind = id => PING_KINDS.indexOf(id);
  receive({ l: [[1, kind('enemy'), 'ann', 6000, 0, 0, -20], [2, 99, 'ann', 6000, 1, 1, 1], [3, kind('yes'), 'bo', 1500], [4, kind('enemy'), 'ann', 6000, null, 0, 0], 'junk'] });
  frame();
  assert.deepEqual(lines, [{ id: 'ann', text: 'ENEMY HERE' }, { id: 'bo', text: 'YES' }], 'one feed line each; unknown and broken rows are skipped');
  assert.equal(sounds, 1, 'one cue per frame');
  const marks = () => hud.root.children.filter(node => node.className === 'tp-mark');
  assert.deepEqual([marks().length, marks()[0].dataset.edge, marks()[0].textContent.includes('20 M')], [1, 'false', true]);
  receive({ l: [[1, kind('enemy'), 'ann', 5000, 0, 0, -20], [5, kind('going'), 'me', 6000, 0, 0, 40], [6, kind('help'), 'me', 9000, 0, 0, 0]] });
  frame();
  assert.deepEqual(lines.slice(2), [{ id: 'me', text: 'NEED HELP' }], 'the own mark needs no line, the own call for help does');
  assert.deepEqual(marks().map(node => node.dataset.edge), ['false', 'true'], 'a mark behind the player is pinned to the edge');
  const [, x, y] = marks()[1].style.transform.match(/translate\((.+)px, (.+)px\)/).map(Number);
  assert.ok(x >= 0 && x <= 1440 && y >= 0 && y <= 900);
  frame({ hidden: true });
  assert.ok(!isShown(hud.root), 'no marks over a replay');
  frame({ now: performance.now() + 7000 });
  assert.equal(marks().length, 0, 'marks end by themselves');
  receive({ l: [] });
  assert.equal(sounds, 2);
  hud.dispose();
  assert.equal(receive, null);
}
console.log('team pings: ok');
