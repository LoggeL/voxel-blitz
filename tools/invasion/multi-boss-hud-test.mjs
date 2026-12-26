#!/usr/bin/env node
// Multi-boss authoritative snapshots and HUD rendering: deterministic non-flickering ordering for
// simultaneous bosses/battleships, duplicate-name disambiguation, gun pips, urgent/open phase flags,
// and keyed DOM reconciliation in public/js/invasion/hud/index.js.
//   node tools/invasion/multi-boss-hud-test.mjs
import assert from 'node:assert/strict';
import { GameEngine } from '../../server/game.js';
import { TICK_MS } from '../../server/protocol/admission.js';
import { createMapState, getMapMeta } from '../../shared/worlddata.js';
import { bossModel, bossesModel } from '../../public/js/invasion/hud/model.js';
import { create as createHud } from '../../public/js/invasion/hud/index.js';

let checks = 0;
const ok = (value, label) => { assert.ok(value, label); checks++; };
const eq = (actual, expected, label) => { assert.deepEqual(actual, expected, label); checks++; };

// --- 1. Server authoritative multi-boss snapshot -----------------------------------------------------
{
  const engine = new GameEngine({
    mode: 'conquest', conquestVariant: 'invasion',
    mapMeta: getMapMeta('longwatch'), world: createMapState('longwatch'),
    rules: { invasionSeed: 11 }, broadcast() {},
  });
  const policy = engine.mode.policy, { units, api } = { units: policy.units, api: policy.units.api };
  policy.debugEnabled = true;
  engine.addClient('h1', 'h1');
  const p = engine.entities.get('h1');
  for (let i = 0; i < 5; i++) engine.step(TICK_MS);
  policy.waves.step = () => null;
  policy.waves.phase = 'assault';
  policy.waves.wave = 12;
  const post = policy.lines.frontLine().def.post;
  for (const sys of [policy.barrage, policy.strayfire, policy.outposts, policy.fieldworks]) sys.tick = () => {};

  eq(units.bossesSnapshot(), [], 'empty field yields empty bosses array');
  eq(policy._conquestExtras().invasion.bosses, [], 'snapshot carries bosses array');

  // Spawn a CATHEDRAL plus two REQUIEM battleships simultaneously.
  const cathedral = units.spawn('cathedral', post.x + 80, api.groundY(post.x + 80, post.z), post.z, { force: true });
  ok(policy._debug({ command: 'x', arg: 'flagship_fleet' }, p).ok, 'spawn 2-ship REQUIEM squadron');
  const mod = policy.extras.module('flagship');
  eq(mod.ships.length, 2, 'two battleships active');
  for (const s of mod.ships) s.skip();

  const list0 = units.bossesSnapshot();
  eq(list0.length, 3, 'all 3 simultaneous bosses appear in bossesSnapshot');
  eq(list0.map(b => [b.id, b.name, b.tag ?? '']), [
    [cathedral.n, 'CATHEDRAL', ''],
    [mod.ships[0].u.n, 'REQUIEM', 'I'],
    [mod.ships[1].u.n, 'REQUIEM', 'II'],
  ], 'deterministic spawn-id ordering with squadron tags');

  // Shooting different bosses back and forth NEVER reorders or swaps entries in bossesSnapshot!
  const hit = (u, zone, amt) => { u.body.markHit(zone, null, 'he'); u.body.takeDamage(amt, false, p, 'rocket'); };
  hit(mod.ships[1].u, 'gunA', 400);
  engine.step(TICK_MS * 2);
  const afterShip2Hit = units.bossesSnapshot();
  eq(afterShip2Hit.map(b => b.id), list0.map(b => b.id), 'hitting ship II does not reorder bosses');
  ok(afterShip2Hit[2].parts.find(pt => pt.id === 'gunA').hp < 1, 'part damage reflects immediately in ship II row');

  for (let i = 0; i < 360; i++) engine.step(TICK_MS); // > BOSS_TURN_MS (5s)
  hit(cathedral, 'kneeFL', 500);
  engine.step(TICK_MS * 2);
  eq(units.bossesSnapshot().map(b => b.id), list0.map(b => b.id), 'order stays rock-solid past BOSS_TURN_MS');

  // Open eye on ship I while CATHEDRAL is on the field: both status cues appear simultaneously!
  ok(mod.ships[0].openEye(), 'ship I opens eye laser');
  const snapWithEye = policy._conquestExtras().invasion;
  eq(snapWithEye.bosses.length, 3, 'snapshot carries all 3 bosses');
  eq(snapWithEye.bosses[0].cores[0].status, 'armored', 'CATHEDRAL heart status stays visible');
  eq(snapWithEye.bosses[1].phase.id, 'eye', 'REQUIEM I eye phase appears simultaneously');
  eq(snapWithEye.bosses[2].phase, undefined, 'REQUIEM II stays independent');

  // Kill CATHEDRAL: only CATHEDRAL disappears, ships I and II stay intact in order.
  units.kill(cathedral, { silent: true });
  const afterCathedral = units.bossesSnapshot();
  eq(afterCathedral.map(b => [b.id, b.tag]), [
    [mod.ships[0].u.n, 'I'],
    [mod.ships[1].u.n, 'II'],
  ], 'removing one boss leaves remaining bosses in place');

  for (const u of units.list()) units.kill(u, { silent: true });
  eq(units.bossesSnapshot(), [], 'clearing field empties bosses');
}

// --- 2. Client bossesModel read model ----------------------------------------------------------------
{
  eq(bossesModel(null), [], 'null state -> empty array');
  eq(bossesModel({ boss: null, bosses: [] }), [], 'no bosses -> empty array');

  // Legacy fallback: state with only `boss` (no `bosses`) still yields 1 entry.
  const legacy = bossesModel({ boss: { name: 'ABBOT', hp: 4000, maxHp: 9500, parts: [] } });
  eq(legacy.length, 1, 'legacy single-boss fallback works');
  eq(legacy[0].displayName, 'ABBOT', 'single boss is not numbered');

  // Multi-boss with duplicate names (even without server tags, e.g. Encore TWO ABBOTS).
  const multi = bossesModel({
    bosses: [
      { id: 10, type: 'cathedral', name: 'CATHEDRAL', hp: 10080, maxHp: 14000, parts: [], cores: [{ id: 'heart', status: 'armored', left: 2 }] },
      { id: 14, type: 'requiem', name: 'REQUIEM', tag: 'I', hp: 5900, maxHp: 10200,
        parts: [{ id: 'gunA', alive: true, hp: 1 }, { id: 'gunB', alive: false, hp: 0 }, { id: 'gunC', alive: true, hp: 0.6 }, { id: 'flak', alive: true, hp: 1 }],
        phase: { id: 'eye', ms: 2400, of: 4800 } },
      { id: 22, type: 'requiem', name: 'REQUIEM', tag: 'II', hp: 9690, maxHp: 10200,
        parts: [{ id: 'gunA', alive: true, hp: 1 }, { id: 'gunB', alive: true, hp: 1 }, { id: 'gunC', alive: true, hp: 1 }, { id: 'flak', alive: true, hp: 1 }] },
    ],
  });
  eq(multi.map(b => [b.id, b.displayName]), [['10', 'CATHEDRAL'], ['14', 'REQUIEM I'], ['22', 'REQUIEM II']], 'stable ids and Roman numeral labels');
  eq(multi[0].word, 'HEART ARMORED · 2 PARTS LEFT');
  eq([multi[1].word, multi[1].open, multi[1].urgent, multi[1].shortWord], ['EYE OPEN · SHOOT INTO IT', true, true, 'EYE!'], 'active laser phase flags open+urgent+mobile shortWord');
  eq(multi[1].pips.map(p => p.alive), [true, false, true], 'REQUIEM gun pips track individual turrets');
  eq([multi[2].word, multi[2].pips.length, multi[2].shortWord], ['3 GUNS', 3, '3G · 95%'], 'idle battleship shows remaining gun count');

  // Live server shape with closed eye core shows both remaining guns and eye state.
  const withEyeCore = bossesModel({
    bosses: [{
      id: 23, type: 'requiem', name: 'REQUIEM', hp: 8000, maxHp: 10000,
      parts: [{ id: 'gunA', alive: true, hp: 1 }, { id: 'gunB', alive: false, hp: 0 }, { id: 'gunC', alive: true, hp: 1 }],
      cores: [{ id: 'eye', status: 'closed' }],
    }],
  });
  eq(withEyeCore[0].word, '2 GUNS · EYE CLOSED', 'live battleship with closed eye core shows gun count + eye state');

  // Encore untagged duplicates get automatic Roman numerals.
  const encoreDup = bossesModel({
    bosses: [
      { id: 30, type: 'abbot', name: 'ABBOT', hp: 9000, maxHp: 9500, parts: [] },
      { id: 35, type: 'abbot', name: 'ABBOT', hp: 8000, maxHp: 9500, parts: [] },
    ],
  });
  eq(encoreDup.map(b => b.displayName), ['ABBOT I', 'ABBOT II'], 'untagged duplicate bosses receive Roman numerals');

  // Single bossModel compatibility preserved.
  const single = bossModel({ boss: { name: 'REQUIEM', hp: 6000, maxHp: 12000, parts: [{ id: 'gunA', alive: true, hp: 1 }] } });
  eq([single.name, single.fraction], ['REQUIEM', 0.5], 'bossModel remains backward-compatible');
}

// --- 3. Keyed DOM rendering & zero-flicker reconciliation --------------------------------------------
{
  class FakeEl {
    constructor(tag) {
      this.tagName = tag.toUpperCase();
      this.className = '';
      this.children = [];
      this.parentNode = null;
      this.dataset = {};
      this.attributes = {};
      this.style = { setProperty(k, v) { this[k] = v; } };
      this.hidden = false;
      this.title = '';
      this._text = '';
      this._html = '';
    }
    get textContent() { return this._text; }
    set textContent(v) { this._text = String(v); if (v === '') this.children.length = 0; }
    get innerHTML() { return this._html; }
    set innerHTML(v) { this._html = String(v); }
    setAttribute(k, v) { this.attributes[k] = String(v); }
    addEventListener() {}
    appendChild(child) {
      if (child.parentNode) child.remove();
      child.parentNode = this;
      this.children.push(child);
      return child;
    }
    insertBefore(child, ref) {
      if (child.parentNode) child.remove();
      child.parentNode = this;
      const idx = ref ? this.children.indexOf(ref) : -1;
      if (idx < 0) this.children.push(child);
      else this.children.splice(idx, 0, child);
      return child;
    }
    remove() {
      if (!this.parentNode) return;
      const idx = this.parentNode.children.indexOf(this);
      if (idx >= 0) this.parentNode.children.splice(idx, 1);
      this.parentNode = null;
    }
    querySelectorAll(cls) {
      const want = cls.replace(/^\./, ''), out = [];
      const walk = n => { for (const c of n.children) { if (c.className.split(' ').includes(want)) out.push(c); walk(c); } };
      walk(this);
      return out;
    }
    querySelector(cls) { return this.querySelectorAll(cls)[0] ?? null; }
  }

  const head = new FakeEl('head'), body = new FakeEl('body');
  const origDoc = globalThis.document, origPerf = globalThis.performance;
  let fakeNow = 1000;
  globalThis.document = { head, body, createElement: tag => new FakeEl(tag), getElementById: () => null };
  globalThis.performance = { now: () => fakeNow };

  try {
    const state = {
      wave: 12, waves: 12, phase: 'assault', front: 1,
      lines: [{ n: 1, name: 'DORNFELD', state: 'held', capture: 0 }],
      hostiles: { alive: 40, queued: 12 },
      bosses: [
        { id: 10, type: 'cathedral', name: 'CATHEDRAL', hp: 10000, maxHp: 14000, parts: [], cores: [{ id: 'heart', status: 'armored', left: 3 }] },
        { id: 14, type: 'requiem', name: 'REQUIEM', tag: 'I', hp: 7000, maxHp: 10200,
          parts: [{ id: 'gunA', alive: true, hp: 1 }, { id: 'gunB', alive: true, hp: 1 }, { id: 'gunC', alive: false, hp: 0 }],
          phase: { id: 'eye', ms: 3000, of: 4800 } },
        { id: 22, type: 'requiem', name: 'REQUIEM', tag: 'II', hp: 10200, maxHp: 10200,
          parts: [{ id: 'gunA', alive: true, hp: 1 }, { id: 'gunB', alive: true, hp: 1 }, { id: 'gunC', alive: true, hp: 1 }] },
      ],
    };
    const ctx = {
      state, match: { phase: 'live' }, app: {}, players: [], selfId: 'p1', mapMeta: null, snapshot: null,
      act: () => true, onKey: () => {},
    };
    const hud = createHud(ctx);
    const root = body.children.find(c => c.className === 'inv-hud');
    const bossContainer = root.querySelector('.inv-boss');
    ok(bossContainer, 'boss container preserves .inv-boss selector for encore/markers');

    hud.update(0.016, { state, serverTime: 1000 });
    eq([bossContainer.hidden, bossContainer.dataset.count, bossContainer.dataset.multi, bossContainer.dataset.dense],
      [false, '3', 'true', 'false'], '3 simultaneous boss rows rendered');
    const rowsBefore = [...bossContainer.children];
    eq(rowsBefore.map(r => r.querySelector('.inv-boss-name').textContent), ['CATHEDRAL', 'REQUIEM I', 'REQUIEM II'], 'all 3 names displayed simultaneously');
    eq(rowsBefore[1].dataset.urgent, 'true', 'laser ship row marked urgent');
    eq(rowsBefore[1].querySelectorAll('.inv-boss-pip').map(p => p.dataset.alive), ['true', 'true', 'false'], 'gun pips reflect live/broken turrets');

    // Update HP & phase: existing row nodes MUST be reused in-place (zero flicker).
    fakeNow += 300;
    state.bosses[1].hp = 5100;
    state.bosses[1].phase = { id: 'burn', ms: 2000, of: 4600 };
    state.bosses[2].hp = 8160;
    hud.update(0.016, { state, serverTime: 1300 });
    eq(bossContainer.children[0], rowsBefore[0], 'CATHEDRAL DOM node reused');
    eq(bossContainer.children[1], rowsBefore[1], 'REQUIEM I DOM node reused');
    eq(bossContainer.children[2], rowsBefore[2], 'REQUIEM II DOM node reused');
    eq(rowsBefore[1].querySelector('.inv-boss-bar').children[0].style.width, '50.0%', 'REQUIEM I bar width updated');
    eq(rowsBefore[2].querySelector('.inv-boss-bar').children[0].style.width, '80.0%', 'REQUIEM II bar width updated');
    eq(rowsBefore[1].querySelector('.inv-boss-word').textContent, 'BURNING THE LINE', 'REQUIEM I phase updated');

    // Adding a 4th boss activates dense 2-column mode.
    fakeNow += 300;
    state.bosses.push({ id: 30, type: 'abbot', name: 'ABBOT', hp: 9500, maxHp: 9500, parts: [] });
    hud.update(0.016, { state, serverTime: 1600 });
    eq([bossContainer.dataset.count, bossContainer.dataset.dense], ['4', 'true'], '4 bosses triggers dense 2-column layout');

    // Clearing all bosses hides container and removes rows cleanly.
    fakeNow += 300;
    state.bosses = [];
    hud.update(0.016, { state, serverTime: 1900 });
    eq([bossContainer.hidden, bossContainer.children.length], [true, 0], 'clearing bosses hides and cleans container');

    hud.dispose();
  } finally {
    globalThis.document = origDoc;
    globalThis.performance = origPerf;
  }
}

console.log(`multi-boss-hud-test: ${checks} checks passed`);
process.exit(0);
