#!/usr/bin/env node
// Invasion first-match coaching, Node only: the steps tick off against a real InvasionPolicy (snapshot
// rows, fx, hit and kill events), and the module mounts, dismisses and remembers against a DOM stub.
import assert from 'node:assert/strict';
import { GameEngine } from '../../server/game.js';
import { TICK_MS } from '../../server/protocol/admission.js';
import { fireMountedRay } from '../../server/sim/combat.js';
import { unitDef } from '../../shared/invasion/units/index.js';
import { create } from '../../public/js/invasion/tutorial/index.js';
import { STEP_IDS } from '../../public/js/invasion/tutorial/steps.js';
import { TUTORIAL_KEY, loadProgress, saveProgress } from '../../public/js/invasion/tutorial/store.js';
import { TutorialTracker, weakZoneAt } from '../../public/js/invasion/tutorial/tracker.js';

const started = performance.now();
let checks = 0;
const ok = (value, message) => { assert.ok(value, message); checks++; };
const eq = (actual, expected, message) => { assert.deepEqual(actual, expected, message); checks++; };

// ---- weak zones -----------------------------------------------------------------------------------
{
  const acolyte = { def: unitDef('acolyte'), x: 100, y: 10, z: 50, yaw: 0 };
  eq(weakZoneAt(acolyte, 100, 11.34, 49.64), 'core', 'a hit on the chest core is a core hit');
  eq(weakZoneAt(acolyte, 100, 10.3, 49.72), null, 'a hit on the legs is not');
  // Facing west (yaw PI/2) the chest points to -X.
  eq(weakZoneAt({ ...acolyte, yaw: Math.PI / 2 }, 99.64, 11.34, 50), 'core', 'zones turn with the unit');
  eq(weakZoneAt({ ...acolyte, yaw: -Math.PI / 2 }, 99.64, 11.34, 50.9), null, 'and do not count from behind');
  const stilt = { def: unitDef('stilt'), x: 0, y: 0, z: 0, yaw: 0, lost: id => id === 'kneeL' };
  eq(weakZoneAt(stilt, -0.9, 2.1, 0), null, 'a destroyed knee is no weak point');
  eq(weakZoneAt(stilt, 0.9, 2.1, 0), 'kneeR', 'the other knee still is');
  eq(weakZoneAt(null, 0, 0, 0), null, 'an unknown unit gives no zone');
}

// ---- detection against the real match ------------------------------------------------------------
const SX = 420, SY = 40, SZ = 120, GROUND = 2;
const spot = (x, z) => ({ x: x + 0.5, y: GROUND, z: z + 0.5 });
const ring = (x, z) => Array.from({ length: 8 }, (_, i) => ({ ...spot(x + Math.round(Math.cos(i * Math.PI / 4) * 5), z + Math.round(Math.sin(i * Math.PI / 4) * 5)), yaw: 0 }));
const lineRow = (n, flag, x) => ({
  n, name: `LINE ${n}`, flag, post: { ...spot(x, 60), radius: 12 },
  buildZone: { x0: x, z0: 20, x1: x + 70, z1: 100 },
  spawns: [{ side: 'center', x: x + 100, z: 52, w: 16, d: 14 }],
  deploy: ring(x - 25, 60), airEntry: [{ x: x + 110, y: 26, z: 60 }], vehiclePads: [],
});
const lines = [lineRow(1, 'E', 290), lineRow(2, 'D', 180), lineRow(3, 'C', 70)];
const flagRow = (id, x) => ({ id, name: `Flag ${id}`, ...spot(x, 60), radius: 12, home: 'alpha', spawns: ring(x - 25, 60) });
const mapMeta = {
  id: 'longwatch', dimensions: { sx: SX, sy: SY, sz: SZ },
  spawns: { conquest: { alpha: ring(30, 60), bravo: ring(400, 60) } },
  invasion: { lines, forge: null },
  conquest: { version: 2, bases: {}, combatArea: { minX: 2, maxX: SX - 2, minZ: 2, maxZ: SZ - 2 }, vehicleSpawns: [],
    flags: [flagRow('C', 70), flagRow('D', 180), flagRow('E', 290)] },
};
const cells = new Map();
const world = {
  dimensions: { sx: SX, sy: SY, sz: SZ },
  getBlock(x, y, z) {
    if (x < 0 || z < 0 || x >= SX || z >= SZ || y < GROUND) return 1;
    return cells.get(`${x},${y},${z}`) ?? 0;
  },
  setBlock(x, y, z, id) { cells.set(`${x},${y},${z}`, id); return true; },
  findSpawns: () => [spot(20, 20)],
};

const ticked = [];
let clock = 0, unitFor = () => null;
const tracker = new TutorialTracker({ selfId: () => 'h1', unitAt: id => unitFor(id), onDone: id => ticked.push(id) });
let lastState = null;
const game = new GameEngine({ mode: 'conquest', conquestVariant: 'invasion', mapMeta, world, broadcast: snap => {
  for (const event of snap.events) {
    if (event.kind === 'inv_fx') for (const entry of event.list) tracker.onFx(entry, clock);
    else tracker.onGameEvent(event, clock);
  }
  const state = snap.match?.conquest?.invasion;
  if (state) { lastState = state; tracker.onState(state, clock); }
} });
const policy = game.mode.policy;
policy.debugEnabled = true;
const run = ms => { for (let t = 0; t < ms; t += TICK_MS) { clock += TICK_MS; game.step(TICK_MS); } };
game.addClient('h1', 'h1');
game.addClient('h2', 'h2');
const me = game.entities.get('h1'), mate = game.entities.get('h2');
const place = (p, x, z) => Object.assign(p, { x, y: GROUND, z, vx: 0, vy: 0, vz: 0, hp: 100, state: 'alive', spawnProtected: false, spawnProtectedUntil: 0 });
place(me, 310.5, 60.5);
place(mate, 310.5, 80.5);
/** Send one action the way the client does: observed first, then handled by the policy. */
const act = text => {
  tracker.noteAction(text, clock);
  place(me, me.x, me.z);
  policy.buy(me, text);
  run(1300);
};

run(1200);
ok(lastState && lastState.phase === 'build', 'the match starts in a build phase');
eq(tracker.current(), 'build', 'the first hint is build mode');
tracker.update(clock, { buildMode: false, self: { x: me.x, z: me.z, alive: true }, posts: lines.map(l => l.post) });
eq([...tracker.done], [], 'nothing is ticked before the player does anything');
tracker.update(clock, { buildMode: true, self: { x: me.x, z: me.z, alive: true } });
eq(ticked, ['build'], 'opening build mode ticks the first step');
eq(tracker.current(), 'wall', 'then a wall is next');

// A teammate's wall is not mine.
policy.structures.place('wall', { x: 330, y: GROUND, z: 90 }, 0, mate, { free: true, instant: true });
tracker.sawAct = true;
run(1300);
ok(!tracker.done.has('wall'), 'a teammate building does not tick the wall step');

// A refused placement is not mine either.
act('inv:build:wall:10:2:10:0');
ok(!tracker.done.has('wall'), 'a refused placement does not tick');

act('inv:build:wall:322:2:60:0');
ok(tracker.done.has('wall'), 'placing a wall ticks once its row arrives');
eq(tracker.current(), 'ready', 'then ready');

const wall = policy.structures.list().find(s => s.kind === 'wall' && s.z < 75);
ok(wall, 'the placed wall exists');
run(20000);
policy.structures.damage(wall.id, wall.hp * 0.6, null);
run(1500);
ok(tracker.damaged && !tracker.done.has('repair'), 'a damaged wall is noticed');
eq(tracker.current(), 'repair', 'a damaged wall moves repair up');
policy.economy.set(5000);
act(`inv:repair:${wall.id}`);
ok(tracker.done.has('repair'), 'repairing ticks');

act('inv:call:resupply:320:2:50:0');
ok(tracker.done.has('support'), 'a support call ticks when its fx arrives');

// A bare gun brings up the step for the modules; only the own one ticks it.
{
  eq([tracker.bare, tracker.current()], [false, 'ready'], 'without a gun there is nothing to upgrade');
  const gun = policy.structures.place('mgturret', { x: 318, y: GROUND, z: 66 }, 0, mate, { free: true, instant: true }).structure;
  run(1300);
  eq([tracker.bare, tracker.current()], [true, 'module'], 'a finished gun without a module brings up the step');
  const other = policy.structures.place('mgturret', { x: 318, y: GROUND, z: 76 }, 0, mate, { free: true, instant: true }).structure;
  place(mate, 320.5, 76.5);
  policy.economy.set(5000);
  policy.buy(mate, `inv:mod:${other.id}:1`);
  run(1300);
  ok(other.data.mod === 1 && !tracker.done.has('module'), 'the module of a teammate does not tick it');
  place(me, 320.5, 66.5);
  act(`inv:mod:${gun.id}:2`);
  ok(tracker.done.has('module') && !tracker.bare, 'the own one does');
}

// Ready: a teammate's ready does not count, the own one does.
policy.waves.jump?.(1, game.now);
if (policy.waves.phase !== 'build') { policy.buy(me, 'inv:debug:skip'); run(200); policy.buy(me, 'inv:debug:killall'); }
{
  const t = new TutorialTracker({ selfId: () => 'h1' });
  t.onState({ phase: 'build', ready: ['h2'] }, 0);
  ok(!t.done.has('ready'), 'a teammate pressing ready does not tick');
  t.noteAction('inv:ready', 100);
  t.onFx(['refused', 'h1', 'ready', 'phase'], 200);
  t.onState({ phase: 'assault', ready: [] }, 300);
  ok(!t.done.has('ready'), 'a refused ready does not tick');
  t.onState({ phase: 'build', ready: [] }, 400);
  t.noteAction('inv:ready', 500);
  t.onState({ phase: 'assault', ready: [] }, 600);
  ok(t.done.has('ready'), 'a ready that starts the wave at once ticks');
}
tracker.onState({ phase: 'build', ready: ['h1'], front: 1 }, clock);
ok(tracker.done.has('ready'), 'being in the ready list ticks');

// Core: a kill through the legs does not count, a kill through the chest core does.
for (const u of policy.units.list()) policy.units.kill(u, { silent: true });
me.bot = true; // no lag rewind
const shoot = height => {
  place(me, 310.5, 110.5);
  const u = policy.units.spawn('acolyte', 380.5, GROUND, 110.5, { yaw: 0, force: true });
  u.body.record(game.now);
  unitFor = id => (id === u.id ? u : null);
  fireMountedRay(me, [380.5, GROUND + height, 105.5], [0, 0, 1], { damage: 900, cls: 'small', range: 100, key: 'test' }, game.contexts.combat);
  ok(!u.alive, `the shot at ${height} m kills the acolyte`);
  run(TICK_MS * 3);
};
shoot(0.5);
ok(!tracker.done.has('core'), 'a kill through the legs does not tick');
shoot(1.34);
ok(tracker.done.has('core'), 'a kill through the orange core ticks');
{
  const u = { def: unitDef('acolyte'), x: 0, y: 0, z: 0, yaw: 0 };
  const t = new TutorialTracker({ selfId: () => 'h1', unitAt: () => u });
  t.onGameEvent({ kind: 'hit', attacker: 'h2', victim: 'choir:4', vx: 0, vy: 1.34, vz: -0.36, lethal: true }, 0);
  ok(!t.done.has('core'), 'a teammate core kill does not tick');
  t.onGameEvent({ kind: 'hit', attacker: 'h1', victim: 'choir:5', vx: 0, vy: 1.34, vz: -0.36 }, 0);
  t.onGameEvent({ kind: 'kill', killer: 'h1', victim: 'choir:5' }, 100);
  ok(t.done.has('core'), 'a kill event after an own core hit ticks without the lethal flag');
}

// Fall back: the front moves west, the player walks to the new post.
const posts = lines.map(l => l.post);
ok(!tracker.done.has('fallback'), 'fall back is open until a line is lost');
policy.buy(me, 'inv:debug:line:2');
run(1500);
eq(tracker.front, 2, 'the front moved to line 2');
eq(tracker.lostLine, 1, 'line 1 is the loss to answer');
eq(tracker.current(), 'fallback', 'a lost line makes falling back the hint');
tracker.update(clock, { self: { x: 300, z: 60, alive: true }, posts });
ok(!tracker.done.has('fallback'), 'standing on the lost post does not tick');
tracker.update(clock, { self: { x: 190, z: 60, alive: false }, posts });
ok(!tracker.done.has('fallback'), 'being dead does not tick');
tracker.update(clock, { self: { x: 190, z: 60, alive: true }, posts });
ok(tracker.done.has('fallback'), 'reaching the next post ticks');
eq([...tracker.done].sort(), [...STEP_IDS].sort(), 'all steps were reachable');
eq(tracker.current(), null, 'nothing is left to coach');
ok(STEP_IDS.length >= 6 && STEP_IDS.length <= 8, 'a handful of hints');
{
  const t = new TutorialTracker();
  t.onState({ phase: 'assault', front: 1 }, 0);
  t.onState({ phase: 'assault', front: 2 }, 100);
  t.onState({ phase: 'build', front: 1 }, 200);
  eq(t.lostLine, null, 'a counterattack clears the fall-back hint');
  eq(new TutorialTracker({ done: ['core', 'nonsense'] }).done.size, 1, 'unknown saved ids are dropped');
}

// ---- persistence ----------------------------------------------------------------------------------
const memory = () => {
  const data = new Map();
  return { data, getItem: key => data.get(key) ?? null, setItem: (key, value) => data.set(key, String(value)) };
};
{
  const storage = memory();
  eq(loadProgress(storage), { done: [], dismissed: false, retired: false }, 'a new player starts fresh');
  saveProgress(storage, { done: ['build', 'wall'], dismissed: true, retired: false });
  eq(loadProgress(storage), { done: ['build', 'wall'], dismissed: true, retired: false }, 'progress round-trips');
  storage.setItem(TUTORIAL_KEY, '{broken');
  eq(loadProgress(storage).dismissed, false, 'broken storage falls back to fresh');
  const blocked = { getItem() { throw new Error('denied'); }, setItem() { throw new Error('denied'); } };
  eq(loadProgress(blocked).done, [], 'blocked storage reads as fresh');
  saveProgress(blocked, { done: [] });
}

// ---- the module against a DOM stub ----------------------------------------------------------------
class Node_ {
  constructor(tag, text = '') {
    this.tag = tag; this.children = []; this.parent = null; this.text = text;
    this.className = ''; this.dataset = {}; this.style = {}; this.attributes = {}; this.listeners = {}; this.hidden = false;
    const classes = () => new Set(this.className.split(/\s+/).filter(Boolean));
    this.classList = {
      contains: name => classes().has(name),
      add: name => { this.className = [...classes().add(name)].join(' '); },
      remove: name => { const set = classes(); set.delete(name); this.className = [...set].join(' '); },
      toggle: (name, force) => { if (force) this.classList.add(name); else this.classList.remove(name); },
    };
  }
  append(...nodes) { for (const node of nodes) { node.parent = this; this.children.push(node); } }
  remove() { if (this.parent) this.parent.children = this.parent.children.filter(n => n !== this); this.parent = null; }
  setAttribute(name, value) { this.attributes[name] = String(value); }
  addEventListener(type, fn) { this.listeners[type] = fn; }
  set textContent(value) { this.children = []; this.text = String(value); }
  get textContent() { return this.text + this.children.map(n => n.textContent).join(''); }
  find(className) {
    if (this.classList.contains(className)) return this;
    for (const child of this.children) { const hit = child.find?.(className); if (hit) return hit; }
    return null;
  }
}
const hud = new Node_('div'), head = new Node_('head'), html = new Node_('html');
globalThis.document = {
  head, body: new Node_('body'), documentElement: html,
  createElement: tag => new Node_(tag), createTextNode: text => new Node_('#text', text),
  getElementById: id => (id === 'hud' ? hud : null),
};
const storage = memory();
Object.defineProperty(globalThis, 'localStorage', { value: storage, configurable: true });
const sent = [];
function mount() {
  let key = null;
  const ctx = {
    selfId: 'h1', state: { phase: 'build', front: 1, lines: [{ n: 1, name: 'DORNFELD' }, { n: 2, name: 'KALKBRUCH' }] },
    units: { get: () => null }, mapMeta, app: {}, player: { alive: true, x: 310, z: 60 },
    input: { building: false, uiCaptured: false, isBuildMode() { return this.building; } },
    act(action) { sent.push(action); return true; },
    onKey(fn) { key = fn; return () => { key = null; }; },
  };
  const originalAct = ctx.act;
  const module = create(ctx);
  const frame = now => module.update(0.016, { now, state: ctx.state, self: null });
  function press(code) {
    let prevented = false;
    key?.({ code, preventDefault() { prevented = true; } });
    return prevented;
  }
  return { ctx, module, frame, originalAct, press, get bound() { return !!key; } };
}

let m = mount();
m.module.onState(m.ctx.state);
m.frame(1000);
let root = hud.find('vbi-tut');
ok(root && !root.hidden, 'a first match shows the checklist');
ok(head.children.some(n => n.tag === 'link' && n.href === '/styles/invasion-tutorial.css'), 'it brings its stylesheet');
const list = root.find('vbi-tut-list');
eq(list.children.length, STEP_IDS.length, 'one row per step');
const stepState = id => list.children.find(n => n.dataset.step === id).dataset.state;
eq(stepState('build'), 'current', 'build mode is the first hint');
ok(list.children[0].textContent.includes('B'), 'the hint names the key');
m.ctx.input.building = true;
m.frame(2000);
eq(stepState('build'), 'done', 'opening build mode ticks the row');
eq(stepState('wall'), 'current', 'and the next row lights up');
eq(root.find('vbi-tut-count').textContent, '1/8', 'the counter follows');
eq(loadProgress(storage).done, ['build'], 'the tick is remembered');

ok(m.ctx.act('inv:ready') === true && sent.at(-1) === 'inv:ready', 'actions still go out through ctx.act');
m.module.onState({ ...m.ctx.state, phase: 'assault' });
m.frame(3000);
eq(stepState('ready'), 'done', 'an own ready that starts the wave ticks');

html.className = 'vb-touch-mode';
m.module.onEvent(['line', 1, 'lost']);
m.ctx.state = { ...m.ctx.state, front: 2 };
m.ctx.player = { alive: true, x: 400, z: 60 };
m.frame(4000);
eq(stepState('fallback'), 'current', 'a lost line brings up the fall-back hint');
ok(list.children.find(n => n.dataset.step === 'fallback').textContent.includes('Line 1 is lost'), 'and names the line');
root.find('vbi-tut-toggle').listeners.click();
ok(root.classList.contains('is-expanded'), 'a tap on the touch pill opens the list');
html.className = '';

m.ctx.app.killcam = { active: true };
m.frame(4500);
ok(root.hidden, 'hidden during the killcam');
m.ctx.app.killcam = null;
m.frame(4600);
ok(!root.hidden, 'back after it');

ok(!m.press('KeyW'), 'the field manual leaves throttle and movement alone');
ok(m.press('KeyO'), 'the field manual consumes the toggle key');
m.frame(5000);
ok(root.hidden, 'O hides it');
eq(loadProgress(storage).dismissed, true, 'and that is remembered');
m.module.dispose();
ok(!m.bound && !hud.find('vbi-tut') && !head.children.length, 'dispose removes listener, DOM and stylesheet');
ok(m.ctx.act === m.originalAct, 'and hands ctx.act back');

m = mount();
m.frame(1000);
ok(!hud.find('vbi-tut'), 'a dismissed checklist stays away in the next match');
m.press('KeyO');
m.frame(2000);
root = hud.find('vbi-tut');
ok(root && !root.hidden, 'O brings it back');
root.find('vbi-tut-close').listeners.click();
m.frame(3000);
ok(root.hidden && loadProgress(storage).dismissed, 'the close button dismisses it too');
m.module.dispose();

saveProgress(storage, { done: ['build'], dismissed: false, retired: false });
m = mount();
m.module.onState(m.ctx.state);
m.frame(1000);
ok(hud.find('vbi-tut'), 'an unfinished first match resumes');
m.module.onState({ phase: 'assault', front: 1 });
m.ctx.state = { phase: 'defeat', front: 5 };
m.module.onState(m.ctx.state);
m.frame(2000);
ok(hud.find('vbi-tut').hidden, 'the end screen is clear of it');
eq(loadProgress(storage).retired, true, 'the first finished match retires the coaching');
m.module.dispose();
m = mount();
m.frame(1000);
ok(!hud.find('vbi-tut'), 'the second match is quiet');
m.module.dispose();

console.log(`invasion tutorial: ${checks} checks ok in ${Math.round(performance.now() - started)} ms`);
