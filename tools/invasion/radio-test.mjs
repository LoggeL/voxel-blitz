#!/usr/bin/env node
// Invasion commander radio, Node only: the script is complete, the queue orders and rate limits,
// match state / inv_fx / sightings trigger the right lines, and the card fits desktop and a 390 px phone.
import assert from 'node:assert/strict';
import { UNIT_DEFS, UNIT_IDS, unitCode } from '../../shared/invasion/units/index.js';
import { UNIT_FLAG, UNIT_STATE } from '../../shared/invasion/wire.js';
import { LINES, usableVariants, fillLine } from '../../public/js/invasion/radio/lines.js';
import { RadioQueue, TIMING } from '../../public/js/invasion/radio/queue.js';
import { RadioTriggers, sightRange } from '../../public/js/invasion/radio/triggers.js';
import { RadioCard, computeSlot } from '../../public/js/invasion/radio/card.js';
import { Voice } from '../../public/js/invasion/voice.js';
import { create } from '../../public/js/invasion/radio/index.js';
import { SquadPings } from '../../public/js/invasion/radio/pings.js';
import { commRoseModel } from '../../public/js/ui/conquest/comms-state.js';

const started = performance.now();
let seed = 7;
const rand = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);

// ---- the script -------------------------------------------------------------------------------------
const SAMPLE = { wave: 7, waves: 12, s: 10, n: 2, name: 'LONGWATCH KEEP', side: 'north', next: 3, nextName: 'LONGWATCH KEEP', left: 'three', Left: 'Three', unit: 'BELLRINGER' };
for (const [id, def] of Object.entries(LINES)) {
  assert.ok(def.lines.length >= 2, `${id} has variants`);
  assert.ok(['info', 'warn', 'danger', 'good', 'boss'].includes(def.tone), `${id} tone`);
  assert.equal(usableVariants(def, SAMPLE).length, def.lines.length, `${id} uses known placeholders`);
  for (const text of def.lines) {
    const filled = fillLine(text, SAMPLE);
    assert.ok(!/[{}]/.test(filled), `${id} fills completely: ${filled}`);
    assert.ok(filled.length <= 105, `${id} is short enough for the card (${filled.length}): ${filled}`);
  }
}
for (const id of UNIT_IDS) assert.ok(LINES[`sight.${id}`], `first sighting line for ${id}`);
for (let w = 1; w <= 12; w++) assert.ok(LINES[`wave.${w}`], `wave ${w} briefing`);
for (let w = 2; w <= 12; w++) assert.ok(LINES[`intel.${w}`], `intel for wave ${w}`);
for (const id of ['match.start', 'match.join', 'breach', 'post.attack', 'line.lost', 'line.retaken', 'victory', 'defeat']) assert.ok(LINES[id], id);

// Every line the server can send has a script.
for (const id of ['heavy', 'breach', 'dry', 'frag', 'reload', 'patched', 'coming', 'revived', 'order.hold', 'order.all', 'order.post', 'order.follow',
  'order.stop', 'order.focus', 'none.medic', 'none.ammo', 'none.repair']) assert.ok(LINES[`ally.${id}`]?.ally, `ally.${id}`);

// ---- queue ------------------------------------------------------------------------------------------
{
  const q = new RadioQueue({ rand });
  assert.equal(q.update(0), null);
  assert.ok(q.push('wave.clear', 0, { vars: { wave: 1 } }));
  assert.ok(q.push('wave.3', 0));
  assert.equal(q.update(0).id, 'wave.3', 'the higher priority plays first');
  const first = q.current;
  assert.ok(first.duration >= TIMING.minMs && first.duration <= TIMING.maxMs);
  assert.equal(q.update(first.until - 1).serial, first.serial, 'a line stays for its duration');
  assert.equal(q.update(first.until), null, 'a gap follows');
  assert.equal(q.update(first.until + TIMING.calmGapMs).id, 'wave.clear');
  assert.ok(!q.push('nope', 0), 'unknown ids are refused');
  assert.ok(!q.push('breach', 0, { vars: {} }), 'a line whose placeholders cannot be filled is refused');
}
{ // cooldown, dedupe, ttl
  const q = new RadioQueue({ rand });
  const vars = { n: 1, side: 'north' };
  assert.ok(q.push('breach', 0, { key: 'b', cooldown: 20000, vars }));
  q.update(0);
  assert.ok(!q.push('breach', 1000, { key: 'b', cooldown: 20000, vars }), 'same key on air');
  q.update(10000);
  assert.ok(!q.push('breach', 10000, { key: 'b', cooldown: 20000, vars }), 'same key inside its cooldown');
  assert.ok(q.push('breach', 25000, { key: 'b', cooldown: 20000, vars }));
  assert.ok(q.push('breach', 25000, { key: 'b', vars }));
  assert.equal(q.waiting.length, 1, 'a waiting key is not queued twice');
  let dropped = 0;
  q.reset();
  q.push('sight.mite', 0, { onDrop: () => dropped++ });
  q.update(50000);
  assert.equal(q.current, null, 'a stale line does not play');
  assert.equal(dropped, 1);
}
{ // cutting in
  const q = new RadioQueue({ rand });
  q.push('intel.3', 0);
  q.update(0);
  q.push('line.lost', 500, { vars: { n: 1, name: 'DORNFELD', next: 2, nextName: 'KALKBRUCH' } });
  assert.equal(q.update(600).id, 'intel.3', 'the line on air stays readable');
  assert.equal(q.update(TIMING.cutAfterMs).id, 'line.lost', 'an important line cuts in');
  q.push('post.half', 2000, { vars: { name: 'KALKBRUCH' } });
  assert.equal(q.update(4000).id, 'line.lost', 'a less important one waits');
  q.push('victory', 4100, { key: 'outcome', exclusive: true, vars: { waves: 12 } });
  assert.equal(q.update(4100).id, 'victory', 'the outcome cuts in at once');
  assert.ok(!q.push('breach', 4200, { vars: { n: 1, side: 'south' } }), 'nothing follows the outcome');
}
{ // rate limit for chatter, urgent lines pass
  const q = new RadioQueue({ rand });
  let now = 0, played = 0;
  for (const id of ['mite', 'acolyte', 'scythe', 'moth', 'hound', 'bellringer', 'warden']) q.push(`sight.${id}`, 0, { ttl: 1e7 });
  for (; now < TIMING.windowMs - 1; now += 100) {
    const before = q.current?.serial;
    const on = q.update(now);
    if (on && on.serial !== before) played++;
  }
  assert.equal(played, TIMING.windowMax, 'chatter is capped per window');
  assert.equal(q.calmStarts.length, TIMING.windowMax);
  q.push('post.critical', now, { vars: { name: 'DORNFELD' } });
  assert.equal(q.update(now + TIMING.calmGapMs)?.id, 'post.critical', 'urgent lines are not rate limited');
}
{ // variants rotate without repeating back to back
  const q = new RadioQueue({ rand });
  let now = 0, last = null;
  const seen = new Set();
  for (let i = 0; i < 60; i++) {
    q.push('match.join', now, { key: `j${i}`, vars: SAMPLE });
    const text = q.update(now).text;
    assert.notEqual(text, last);
    seen.add(last = text);
    now += 20000;
    q.update(now);
    now += 5000;
  }
  assert.equal(seen.size, LINES['match.join'].lines.length, 'every variant gets used');
}

{ // allied soldiers: off the commander's budget, with their own callsign, stale after a moment
  const q = new RadioQueue({ rand });
  q.push('ally.frag', 0, { call: 'MORALES · ASSAULT' });
  q.push('ally.order.hold', 0, { call: 'KATO · MEDIC' });
  assert.equal(q.update(0).id, 'ally.order.hold', 'an answer to an order before chatter');
  assert.equal(q.current.call, 'KATO · MEDIC');
  assert.equal(q.calmStarts.length, 0, 'the budget is untouched');
  q.reset();
  q.push('ally.dry', 0);
  assert.equal(q.update(6000), null, 'stale chatter is dropped');
}

{ // markers of orders and focus, and the rose that gives them
  const units = new Map([[7, { x: 10, y: 2, z: 5, def: { height: 3 } }]]);
  const inv = { orders: [['me', 'hold', 1, 2, 3, 2], ['me', 'follow', 1, 2, 3, 4]], marks: [[7, 'me'], [8, 'me']] };
  assert.deepEqual(SquadPings.model(inv, { units, selfId: 'me' }), [
    { kind: 'order', x: 1, y: 3.2, z: 3, label: '2 ALLIES' }, { kind: 'mark', x: 10, y: 5.7, z: 5, label: 'FOCUS' }]);
  assert.deepEqual(SquadPings.model({}), []);
  const cq = { invasion: inv, flags: [], squads: [], comms: [] }, self = { id: 'me', alive: true, hp: 100, state: 'alive', team: 'alpha', x: 0, y: 2, z: 0 };
  const label = kind => commRoseModel({ cq, self }).segments.find(s => s.kind === kind);
  assert.deepEqual([label('ride').label, label('order').label, label('order').enabled, label('repair').enabled], ['BACK TO THE LINE', 'HOLD THERE', true, true]);
  delete inv.orders;
  assert.equal(label('ride').label, 'FOLLOW ME');
}

// ---- triggers ---------------------------------------------------------------------------------------
const NAMES = ['DORNFELD', 'KALKBRUCH', 'BRUECKENAU', 'STAUSTUFE', 'LONGWATCH KEEP'];
const state = (over = {}, lines = {}) => ({
  wave: 0, waves: 12, phase: 'build', phaseEndsAt: 60000, front: 1, boss: null,
  lines: NAMES.map((name, i) => ({ n: i + 1, name, state: 'held', capture: 0, ...lines[i + 1] })), ...over,
});
let clock = 0;
const q = new RadioQueue({ rand });
const t = new RadioTriggers(q, { now: () => clock });
/** Ids accepted by the queue while `fn` runs. */
function said(fn) {
  const out = [], push = q.push;
  q.push = function (id, now, options) {
    const ok = push.call(this, id, now, options);
    if (ok) out.push(id);
    return ok;
  };
  try { fn(); } finally { q.push = push; }
  q.waiting.length = 0; q.current = null;
  clock += 60000;
  return out;
}

assert.deepEqual(said(() => t.onState(state(), 0)), ['match.start']);
{
  t.ally = { selfId: () => 'me', callsign: () => 'KATO · MEDIC' };
  assert.deepEqual(said(() => t.onFx(['ally', 'b1', 'coming', 'other'])), [], 'an answer reaches only the player it is for');
  assert.deepEqual(said(() => t.onFx(['ally', 'b1', 'coming', 'me'])), ['ally.coming']);
  assert.deepEqual(said(() => t.onFx(['ally', 'b1', 'heavy', '', 'plowshare', 'north'])), ['ally.heavy']);
  assert.deepEqual(said(() => t.onFx(['ally', 'b1', 'nonsense', ''])), [], 'unknown lines are ignored');
}
assert.deepEqual(said(() => t.onState(state(), 20000)), [], 'nothing without a change');
assert.deepEqual(said(() => t.onState(state(), 51000)), ['wave.soon'], 'countdown before the first wave');
assert.deepEqual(said(() => t.onState(state(), 54000)), [], 'once per wave');
assert.deepEqual(said(() => {
  t.onFx(['wave', 1, 'assault']);
  t.onState(state({ phase: 'assault', wave: 1, phaseEndsAt: null }), 60000);
}), ['wave.1'], 'fx and state announce the wave once');

// First sightings: every type once, only when recognisable, only while alive.
const unit = (id, extra = {}) => ({ def: UNIT_DEFS[unitCode(id)], present: true, visible: true, state: UNIT_STATE.MOVE, x: 30, z: 0, ...extra });
const eye = { camera: { position: { x: 0, z: 0 } }, self: { state: 'alive' } };
assert.deepEqual(said(() => t.onUnits([unit('vesper', { flags: UNIT_FLAG.markA })], eye)), [], 'an interceptor has no strafing lane');
assert.ok(!t.sighted.has('vesper'), 'the later ground attack still has its warning');
assert.deepEqual(said(() => t.onUnits([unit('mite', { visible: false, x: 80 })], eye)), [], 'off screen and not close');
assert.deepEqual(said(() => t.onUnits([unit('mite', { x: 400 })], eye)), [], 'too far to recognise');
assert.deepEqual(said(() => t.onUnits([unit('mite', { present: false }), unit('mite', { state: UNIT_STATE.DYING })], eye)), []);
assert.deepEqual(said(() => t.onUnits([unit('mite')], { ...eye, self: { state: 'dead' } })), [], 'no sightings while dead');
assert.deepEqual(said(() => t.onUnits([unit('mite'), unit('mite'), unit('acolyte', { visible: false })], eye)), ['sight.mite', 'sight.acolyte']);
assert.deepEqual(said(() => t.onUnits([unit('mite')], eye)), [], 'a type is called out once');
for (const id of UNIT_IDS.filter(id => id !== 'mite' && id !== 'acolyte')) {
  assert.deepEqual(said(() => t.onUnits([unit(id)], eye)), [`sight.${id}`], `first sighting of ${id}`);
}
assert.ok(sightRange(UNIT_DEFS[unitCode('cathedral')]) > sightRange(UNIT_DEFS[unitCode('mite')]));
t.sighted.delete('warden');
t.onUnits([unit('warden')], eye);
assert.ok(t.sighted.has('warden'));
q.update(clock + 100000);
assert.ok(!t.sighted.has('warden'), 'a sighting that went stale in the queue can be called again');
clock += 100000;

// Breach with side.
assert.deepEqual(said(() => {
  t.onFx(['breach', 1, 'north', 800, 10, 90]);
  const entry = q.waiting.find(e => e.id === 'breach');
  assert.equal(entry.vars.side, 'north');
  assert.match(q.update(clock).text, /north/);
}), ['breach']);
clock -= 55000;
assert.deepEqual(said(() => t.onFx(['breach', 1, 'north', 800, 10, 92])), [], 'same side is on cooldown');
assert.deepEqual(said(() => t.onFx(['breach', 1, 'south', 800, 10, 230])), ['breach']);

// Post under attack, escalating, then cleared.
const assault = (front, lines) => state({ phase: 'assault', wave: 1, phaseEndsAt: null, front }, lines);
assert.deepEqual(said(() => t.onState(assault(1, { 1: { state: 'contested', capture: 0.1 } }))), ['post.attack']);
assert.deepEqual(said(() => t.onState(assault(1, { 1: { state: 'contested', capture: 0.55 } }))), ['post.half']);
assert.deepEqual(said(() => t.onState(assault(1, { 1: { state: 'contested', capture: 0.85 } }))), ['post.critical']);
assert.deepEqual(said(() => t.onState(assault(1))), ['post.clear']);

// Line lost, from fx and state, once. Line 5 as the fallback gets its own call.
assert.deepEqual(said(() => {
  t.onFx(['line', 1, 'lost']);
  t.onState(assault(2, { 1: { state: 'lost', capture: 1 } }));
}), ['line.lost']);
assert.deepEqual(said(() => t.onFx(['breach', 1, 'center', 800, 10, 160])), [], 'walls of a lost line are not news');

// Wave cleared: scrap call plus intel on the next wave, then the reclaim and the retake.
assert.deepEqual(said(() => t.onState(state({ wave: 1, front: 2, phaseEndsAt: 1e9 }, { 1: { state: 'lost', capture: 1 } }), 0)), ['wave.clear', 'intel.2']);
assert.deepEqual(said(() => t.onState(state({ wave: 1, front: 2, phaseEndsAt: 1e9 }, { 1: { state: 'lost', capture: 0.6 } }), 0)), ['line.reclaim']);
assert.deepEqual(said(() => t.onState(state({ wave: 1, front: 1, phaseEndsAt: 1e9 }), 0)), ['line.retaken']);

const deep = (front) => Object.fromEntries(Array.from({ length: front - 1 }, (_, i) => [i + 1, { state: 'lost', capture: 1 }]));
assert.deepEqual(said(() => t.onState(state({ phase: 'assault', wave: 2, front: 4 }, deep(4)))), ['wave.2', 'line.lost']);
assert.deepEqual(said(() => t.onState(state({ phase: 'assault', wave: 2, front: 5 }, deep(5)))), ['line.lost.last']);

// Bosses: ABBOT in wave 6, then the CATHEDRAL with knees, turrets, health marks and its death.
const boss = (name, hp, dead = []) => ({ name, hp, maxHp: 1000, parts: name === 'ABBOT' ? [] :
  ['kneeFL', 'turretFL', 'kneeFR', 'turretFR', 'kneeRL', 'turretRL', 'kneeRR', 'turretRR'].map(id => ({ id, alive: !dead.includes(id) })) });
const fight = (b, wave = 12) => state({ phase: 'assault', wave, front: 5, boss: b }, deep(5));
assert.deepEqual(said(() => t.onState(fight(boss('ABBOT', 1000), 6))), ['wave.6'], 'ABBOT was already introduced by its sighting');
assert.deepEqual(said(() => t.onState(fight(boss('ABBOT', 450), 6))), ['boss.abbot.half']);
assert.deepEqual(said(() => t.onState(fight(boss('ABBOT', 150), 6))), ['boss.abbot.low']);
assert.deepEqual(said(() => t.onFx(['death', 9, unitCode('abbot'), 0, 0, 0, 0])), ['boss.abbot.down']);
assert.deepEqual(said(() => t.onFx(['death', 10, unitCode('mite'), 0, 0, 0, 0])), []);
t.sighted.delete('cathedral'); t.bosses.delete('cathedral');
assert.deepEqual(said(() => t.onState(fight(boss('CATHEDRAL', 1000)))), ['wave.12', 'sight.cathedral'], 'arrival is called from state.boss');
assert.deepEqual(said(() => t.onState(fight(boss('CATHEDRAL', 700)))), ['boss.cathedral.75']);
assert.deepEqual(said(() => t.onState(fight(boss('CATHEDRAL', 690, ['kneeFL'])))), ['boss.cathedral.knee']);
assert.deepEqual(said(() => t.onState(fight(boss('CATHEDRAL', 600, ['kneeFL', 'turretFL'])))), ['boss.cathedral.turret']);
assert.deepEqual(said(() => t.onState(fight(boss('CATHEDRAL', 200, ['kneeFL', 'turretFL'])))), ['boss.cathedral.25'], 'only the lowest health mark passed is called');
assert.deepEqual(said(() => t.onState(fight(boss('CATHEDRAL', 180, ['kneeFL', 'kneeFR', 'kneeRL', 'kneeRR', 'turretFL'])))), ['boss.cathedral.heart']);
assert.deepEqual(said(() => t.onState(fight(boss('CATHEDRAL', 90, ['kneeFL', 'kneeFR', 'kneeRL', 'kneeRR', 'turretFL', 'turretFR', 'turretRL', 'turretRR'])))), ['boss.cathedral.10', 'boss.cathedral.turrets']);
assert.deepEqual(said(() => t.onFx(['death', 11, unitCode('cathedral'), 0, 0, 0, 0])), ['boss.cathedral.down']);

// Victory once, then silence; a rematch starts over; defeat; a late join.
assert.deepEqual(said(() => t.onState(state({ phase: 'victory', wave: 12, phaseEndsAt: null }))), ['victory']);
assert.deepEqual(said(() => { t.onState(state({ phase: 'victory', wave: 12 })); t.onFx(['breach', 1, 'north']); t.onUnits([unit('mite')], eye); }), []);
assert.deepEqual(said(() => t.onState(state(), 0)), ['match.start'], 'rematch');
assert.deepEqual(said(() => t.onUnits([unit('mite')], eye)), ['sight.mite'], 'sightings reset with the match');
assert.deepEqual(said(() => t.onState(state({ phase: 'defeat', wave: 9, front: 5 }, deep(6)))), ['defeat']);
{
  const fresh = new RadioTriggers(new RadioQueue({ rand }), { now: () => clock });
  fresh.onState(state({ phase: 'assault', wave: 12, front: 3, boss: boss('CATHEDRAL', 300, ['kneeFL']) }, deep(3)));
  assert.deepEqual(fresh.queue.waiting.map(e => e.id), ['match.join'], 'a late join is greeted without replaying the past');
  assert.equal(fresh.queue.update(clock).text.includes('{'), false);
}

// ---- card placement ---------------------------------------------------------------------------------
const rect = (left, top, width, height) => ({ left, top, right: left + width, bottom: top + height, width, height });
const boxOf = (slot, vh, height) => rect(slot.left, vh - slot.bottom - height, slot.width, height);
const hits = (a, b) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
{ // desktop 1280 x 720: a subtitle, in the middle and on the hotbar, clear of minimap, crosshair and ammo
  const minimap = rect(22, 512, 184, 184), hotbar = rect(420, 640, 440, 64), ammo = rect(1010, 610, 250, 90);
  const box = boxOf(computeSlot({ vw: 1280, vh: 720, height: 52, blockers: [hotbar] }), 720, 52);
  assert.equal(box.left + box.width / 2, 640, 'in the middle');
  for (const other of [minimap, hotbar, ammo]) assert.ok(!hits(box, other), 'clear of the rest');
  assert.ok(box.bottom <= hotbar.top && box.top > 720 * 0.6, 'on the hotbar, under the crosshair');
}
{ // phone 390 x 844, minimap at the top, stick bottom left, thumb buttons bottom right
  const stick = rect(12, 728, 96, 96);
  const buttons = [rect(306, 752, 72, 72), rect(234, 620, 48, 48), rect(294, 620, 48, 48), rect(234, 680, 48, 48)];
  const height = 112, slot = computeSlot({ vw: 390, vh: 844, touch: true, height, stick, blockers: buttons });
  const box = boxOf(slot, 844, height);
  assert.ok(box.left >= 0 && box.right <= 390, 'fits a 390 px screen');
  assert.ok(slot.width >= 180, 'still wide enough to read');
  assert.ok(box.top > 390, 'clear of the top stack and banners');
  assert.ok(box.bottom <= stick.top, 'above the stick');
  for (const other of buttons) assert.ok(!hits(box, other), 'clear of the thumb buttons');
  const hotbar = rect(8, 640, 374, 72);
  const raised = boxOf(computeSlot({ vw: 390, vh: 844, touch: true, height, stick, blockers: [hotbar] }), 844, height);
  assert.ok(raised.bottom <= hotbar.top, 'above a hotbar that spans the screen');
}
{ // no HUD yet, and a very short window
  for (const [vw, vh, touch] of [[390, 844, true], [844, 390, true], [1280, 420, false]]) {
    const box = boxOf(computeSlot({ vw, vh, touch, height: 90 }), vh, 90);
    assert.ok(box.left >= 0 && box.top >= 0 && box.right <= vw && box.bottom <= vh, `on screen at ${vw}x${vh}`);
  }
}

// ---- one voice: callouts and radio share the line ---------------------------------------------------
{
  const voice = new Voice(), item = (key, priority, rest = {}) => ({ key, title: key, ms: 3000, priority, ...rest });
  const on = (now, reading) => voice.update(now, reading)?.key ?? null;
  voice.say(item('a', 2), 0);
  assert.equal(on(10, true), null, 'waits for the radio to finish');
  assert.equal(on(20), 'a');
  voice.say(item('b', 1), 30);
  assert.equal(on(40), 'a', 'one at a time');
  voice.say(item('breach:1', 6), 50);
  assert.equal(on(60, true), 'breach:1', 'what is urgent cuts in');
  assert.ok(voice.covers('breach:1:north', 100) && !voice.covers('boss.abbot', 100), 'the radio does not say it again');
  assert.equal(on(3061), 'b', 'then the one that waited');
  assert.equal(on(9000), null);
  voice.say(item('c', 1), 9000);
  assert.equal(on(15000), null, 'what waited out its moment is dropped');
  voice.say(item('wave:3', 3), 15000); on(15001);
  voice.say(item('clear:3', 3), 15100);
  assert.equal(on(15101), 'clear:3', 'a new phase ends the callout of the last');
}

// ---- module and card with a DOM stub ----------------------------------------------------------------
function stubDocument() {
  const node = tag => {
    const classes = new Set(), props = new Map();
    return {
      tag, children: [], parent: null, hidden: false, textContent: '', className: '', dataset: {}, offsetHeight: 90,
      classList: { add: c => classes.add(c), remove: c => classes.delete(c), contains: c => classes.has(c) },
      style: { setProperty: (k, v) => props.set(k, v), getPropertyValue: k => props.get(k) },
      setAttribute() {},
      appendChild(child) { child.parent = this; this.children.push(child); return child; },
      remove() { if (this.parent) this.parent.children.splice(this.parent.children.indexOf(this), 1); this.parent = null; },
    };
  };
  const doc = {
    head: node('head'), body: node('body'), createElement: node,
    documentElement: node('html'), querySelectorAll: () => [],
    defaultView: { innerWidth: 390, innerHeight: 844 },
  };
  return doc;
}
{
  const doc = stubDocument();
  let now = 1000;
  const ctx = { units: { units: new Map() }, serverTime: () => 0 };
  const radio = create(ctx, { document: doc, now: () => now, rand });
  assert.equal(doc.head.children[0].href, '/styles/invasion-radio.css');
  const root = doc.body.children[0];
  assert.equal(root.className, 'inv-radio');
  assert.ok(root.hidden);
  radio.onState(state());
  radio.update(0.016, { camera: null, self: null });
  assert.ok(!root.hidden);
  const text = root.children.find(c => c.className === 'inv-radio-text');
  assert.ok(LINES['match.start'].lines.map(l => fillLine(l, { n: 1, name: 'DORNFELD' })).includes(text.textContent));
  assert.equal(root.dataset.tone, 'info');
  now += 100; radio.update(0.016, {});
  assert.ok(root.classList.contains('is-in'));
  assert.match(root.style.getPropertyValue('--inv-radio-width'), /^\d+px$/);
  now += 20000; radio.update(0.016, {});
  assert.ok(!root.classList.contains('is-in'), 'fades out when the line is over');
  now += 1000; radio.update(0.016, {});
  assert.ok(root.hidden);
  ctx.units.units.set(1, unit('stilt'));
  now += 1000; radio.update(0.016, { camera: eye.camera, self: eye.self });
  assert.equal(root.dataset.tone, 'danger');
  radio.dispose();
  assert.equal(doc.body.children.length, 0);
  assert.equal(doc.head.children.length, 0);
}
{ // no DOM at all: every hook is safe
  const card = new RadioCard(undefined);
  card.render({ serial: 1, text: 'x', tone: 'info', duration: 1 }, 0);
  card.dispose();
  const radio = create({}, { document: null });
  radio.onState(state());
  radio.onState(null);
  radio.onEvent(['breach', 1, 'north', 0, 0, 0]);
  radio.onEvent([]);
  radio.update(0.016, {});
  radio.dispose();
}

console.log(`invasion radio: ${Object.keys(LINES).length} line ids, ${Object.values(LINES).reduce((n, d) => n + d.lines.length, 0)} variants, ok in ${Math.round(performance.now() - started)} ms`);
