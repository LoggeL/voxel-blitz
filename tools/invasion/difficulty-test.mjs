// Invasion difficulty: the host's choice travels through the lobby into the
// match and scales wave budget, unit health, enemy damage and supply income.
//   node tools/invasion/difficulty-test.mjs
import assert from 'node:assert/strict';
import { GameEngine } from '../../server/game.js';
import { LobbyManager } from '../../server/lobby.js';
import { TICK_MS } from '../../server/protocol/admission.js';
import { makeLobbyState } from '../../server/protocol/welcome.js';
import { Economy } from '../../server/modes/conquest/invasion/economy.js';
import { planWave } from '../../server/modes/conquest/invasion/director.js';
import { INVASION_DIFFICULTIES as D, INVASION_DIFFICULTY_IDS, INVASION_RULES, waveBonus, waveBudget } from '../../shared/invasion/rules.js';
import { UNIT_DEFS } from '../../shared/invasion/units/index.js';
import { mulberry32 } from '../../shared/noise.js';

let checks = 0;
const ok = (value, message) => { assert.ok(value, message); checks++; };
const eq = (actual, expected, message) => { assert.deepEqual(actual, expected, message); checks++; };
const near = (actual, expected, message, eps = 0.5) => ok(Math.abs(actual - expected) <= eps, `${message}: ${actual} vs ${expected}`);

eq([...INVASION_DIFFICULTY_IDS], ['recruit', 'veteran', 'nightmare'], 'three levels');
eq([D.veteran.budget, D.veteran.hp, D.veteran.damage, D.veteran.income], [1, 1, 1, 1], 'veteran is the untouched game');

// --- wave budget -----------------------------------------------------------------------
{
  const cost = plan => plan.pushes.flatMap(p => p.units).reduce((n, id) => n + UNIT_DEFS.find(d => d.id === id).cost, 0);
  for (const wave of [2, 7, 11]) {
    const at = id => cost(planWave(wave, 2, mulberry32(wave), { budget: D[id].budget }));
    ok(at('recruit') < at('veteran') && at('veteran') < at('nightmare'), `wave ${wave} grows with the difficulty: ${at('recruit')} ${at('veteran')} ${at('nightmare')}`);
    eq(planWave(wave, 2, mulberry32(wave), { budget: 1 }), planWave(wave, 2, mulberry32(wave)), `wave ${wave} unchanged on veteran`);
  }
  near(waveBudget(8, 3, 4, INVASION_RULES, D.nightmare.budget) / waveBudget(8, 3, 4), D.nightmare.budget, 'budget factor', 0.01);
}

// --- supply income ---------------------------------------------------------------------
{
  const unit = { def: { supply: 7 } };
  for (const id of INVASION_DIFFICULTY_IDS) {
    const e = new Economy();
    e.incomeScale = D[id].income;
    let paid = 0;
    for (let i = 0; i < 200; i++) paid += e.onKill(unit, 1, 1);
    near(paid, 1400 * D[id].income, `${id}: kills pay at the rate, rounding aside`, 1);
    e.reset();
    near(e.onWaveCleared(4, { scale: 1 }), waveBonus(4, { scale: 1 }) * D[id].income, `${id}: wave bonus`, 1);
    e.reset();
    near(e.onLineLost(), INVASION_RULES.income.fallbackGrant * D[id].income, `${id}: fallback grant`, 1);
    eq(e.add(100), 100, `${id}: a refund is not income`);
  }
}

// --- in a match: health, damage, snapshot ----------------------------------------------
{
  const SX = 200, SY = 40, SZ = 120, GROUND = 2;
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
    findSpawns: () => [{ x: 20.5, y: GROUND, z: 20.5 }],
  };
  const spawns = [{ x: 30.5, y: GROUND, z: 60.5, yaw: 0 }];
  const mapMeta = {
    id: 'longwatch', dimensions: { sx: SX, sy: SY, sz: SZ },
    spawns: { conquest: { alpha: spawns, bravo: spawns } },
    invasion: { forge: null, lines: [{ n: 1, name: 'LINE 1', flag: 'E', post: { x: 70.5, y: GROUND, z: 60.5, radius: 12 },
      buildZone: { x0: 60, z0: 20, x1: 130, z1: 100 }, spawns: [{ side: 'center', x: 170, z: 52, w: 16, d: 14 }],
      deploy: spawns, airEntry: [{ x: 180, y: 26, z: 60 }], vehiclePads: [] }] },
    conquest: { version: 2, bases: {}, combatArea: { minX: 2, maxX: SX - 2, minZ: 2, maxZ: SZ - 2 }, vehicleSpawns: [],
      flags: [{ id: 'E', name: 'Flag E', x: 70.5, y: GROUND, z: 60.5, radius: 12, home: 'alpha', spawns }] },
  };
  const game = new GameEngine({ mode: 'conquest', conquestVariant: 'invasion', mapMeta, world, broadcast: () => {} });
  const policy = game.mode.policy, units = policy.units;
  eq(policy.difficulty, 'veteran', 'a match starts on veteran');
  game.addClient('h1', 'h1');
  const p = game.entities.get('h1');
  game.step(TICK_MS);

  const boss = UNIT_DEFS.find(d => d.zones.some(z => z.hp));
  for (const id of INVASION_DIFFICULTY_IDS) {
    policy.setDifficulty(id);
    const rule = D[id];
    eq(policy._conquestExtras().invasion.difficulty, id, `${id} is in match.conquest.invasion`);
    eq(policy.economy.incomeScale, rule.income, `${id}: income factor`);

    const u = units.spawn(boss.id, 150.5, GROUND, 60.5, { force: true });
    eq([u.hp, u.maxHp], [Math.round(boss.hp * rule.hp), Math.round(boss.hp * rule.hp)], `${id}: body health`);
    const zone = u.hpZones[0];
    near(u.partHp[zone.id], zone.hp * rule.hp, `${id}: part health`, 0.01);
    near(units.api.partHealth(u, zone.id), 1, `${id}: a fresh part reads as whole`, 0.001);

    Object.assign(p, { state: 'alive', hp: 100, armor: 0, spawnProtected: false, spawnProtectedUntil: 0 });
    p.takeDamage(40, false, u.body, 'choir_bolt');
    near(100 - p.hp, 40 * rule.damage, `${id}: a unit's hit on a soldier`, 0.01);
    Object.assign(p, { hp: 100 });
    p.takeDamage(40, false, null, 'lava');
    near(100 - p.hp, 40, `${id}: the world's damage is not scaled`, 0.01);

    const placed = policy.structures.place('wall', { x: 100, y: GROUND, z: 60 }, 0, null, { free: true, instant: true });
    ok(placed.ok, `wall placed (${placed.reason})`);
    const s = placed.structure;
    near(policy.structures.damage(s.id, 100, u), 100 * rule.damage, `${id}: a unit's hit on a wall`, 0.01);
    near(policy.structures.damage(s.id, 100, null), 100, `${id}: unowned wall damage is not scaled`, 0.01);
    policy.structures.remove(s.id);

    const hull = () => ({ id: 'v1', type: 'jeep', team: 'alpha', hp: 1e6, x: 90, y: GROUND, z: 60, yaw: 0, damageLog: new Map() });
    const dealt = (attacker, cls) => { const v = hull(); game.vehicles.damageModel.apply(v, 100, attacker, { cls }); return 1e6 - v.hp; };
    policy.setDifficulty('veteran');
    const plain = dealt(u.body, 'he');
    policy.setDifficulty(id);
    ok(plain > 0, 'the hull takes the hit');
    near(dealt(u.body, 'he') / plain, rule.damage, `${id}: a unit's hit on a hull`, 0.01);
    units.kill(u, { silent: true });
  }
  game.stop();
}

// --- lobby: host only, validated, into the engine ----------------------------------------
{
  const sent = [];
  const manager = new LobbyManager({ sendJson: (meta, msg) => { sent.push({ to: meta.id, msg }); return true; },
    sendFrame: () => true, closeClient: () => {} });
  const host = { id: 'host' }, guest = { id: 'guest' };
  const state = () => sent.findLast(row => row.msg.t === 'lobbyState').msg;
  try {
    ok(await manager.create(host, 'Host', 0, 'conquest', 'longwatch'), 'host opens an Invasion lobby');
    const room = host.room;
    ok(await manager.join(guest, 'Guest', room.code), 'guest joins');
    eq(state().invasionDifficulty, 'veteran', 'veteran is the default');
    const settings = { gameMode: 'conquest', map: 'longwatch', bots: 0, conquestVariant: 'invasion' };
    ok(!manager.configure(guest, { ...settings, invasionDifficulty: 'nightmare' }), 'only the host chooses');
    ok(!manager.configure(host, { ...settings, invasionDifficulty: 'impossible' }), 'unknown levels are refused');
    ok(manager.configure(host, { ...settings, invasionDifficulty: 'nightmare' }), 'the host picks nightmare');
    eq(state().invasionDifficulty, 'nightmare', 'everyone sees it');
    eq(room.engine.mode.policy.difficulty, 'nightmare', 'the match has it');
    ok(manager.configure(host, { ...settings, bots: 2 }), 'another setting changes');
    eq(state().invasionDifficulty, 'nightmare', 'and the difficulty stays');
    ok(!('invasionDifficulty' in makeLobbyState({ gameMode: 'tdm', map: 'foundry', invasionDifficulty: 'nightmare' })), 'other modes do not carry it');
  } finally {
    manager.stop();
  }
}

// --- the host's menu -----------------------------------------------------------------
{
  class Element {
    constructor(tag) { Object.assign(this, { tagName: tag.toUpperCase(), children: [], listeners: {}, textContent: '', hidden: false, disabled: false, value: '' }); }
    appendChild(child) { child.parentNode = this; this.children.push(child); return child; }
    set innerHTML(_) { this.children = []; }
    get options() { return this.children.filter(child => child.tagName === 'OPTION'); }
    setAttribute() {}
    addEventListener(type, listener) { (this.listeners[type] ||= []).push(listener); }
    dispatch(type) { for (const listener of this.listeners[type] || []) listener({ type }); }
  }
  globalThis.document = { createElement: tag => new Element(tag) };
  const { LobbySettings } = await import('../../public/js/ui/lobby-settings.js');
  const changes = [];
  const menu = new LobbySettings(new Element('div'), change => changes.push(change));
  const select = menu.controls.invasionDifficulty;
  const lobby = extra => ({ phase: 'waiting', gameMode: 'conquest', map: 'longwatch', conquestVariant: 'invasion', bots: 0, members: [{ id: '1' }], ...extra });
  eq(select.options.map(o => o.textContent), ['RECRUIT', 'VETERAN', 'NIGHTMARE'], 'the three options');
  menu.update(lobby({ invasionDifficulty: 'recruit' }), true);
  eq([select.value, select.parentNode.hidden, select.disabled], ['recruit', false, false], 'shows the room value to the host');
  select.value = 'nightmare';
  select.dispatch('change');
  eq(changes.at(-1).invasionDifficulty, 'nightmare', 'the host requests nightmare');
  menu.update(lobby({ invasionDifficulty: 'nightmare' }), false);
  eq(select.disabled, true, 'guests only look');
  menu.update(lobby({ gameMode: 'tdm', map: 'foundry', conquestVariant: undefined }), true);
  eq(select.parentNode.hidden, true, 'hidden outside Invasion');
  delete globalThis.document;
}

console.log(`Invasion difficulty: ${checks} checks passed.`);
