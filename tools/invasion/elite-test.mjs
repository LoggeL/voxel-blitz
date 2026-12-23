// Ascended (elite) units: spawn, scale, hit zones, multipliers, wire, hooks, debug command, client view.
//   node tools/invasion/elite-test.mjs
import assert from 'node:assert/strict';
import { GameEngine } from '../../server/game.js';
import { TICK_MS } from '../../server/protocol/admission.js';
import { ELITE_RULES, eliteFor } from '../../server/modes/conquest/invasion/units/elite/_core.js';
import { HOOKS } from '../../server/modes/conquest/invasion/units/elite/index.js';
import { combatHitboxes, unitBounds } from '../../shared/player-hitboxes.js';
import { parseInvasionAction } from '../../shared/invasion/actions.js';
import { UNIT_DEFS, UNIT_IDS } from '../../shared/invasion/units/index.js';
import { decodeUnit, encodeUnit } from '../../shared/invasion/wire.js';
import { INVASION_DIFFICULTIES, eliteChance } from '../../shared/invasion/rules.js';
import { ELITE_FX } from '../../public/js/invasion/units/elite/index.js';
import { ELITE_FLAG, UnitView } from '../../public/js/invasion/units/view.js';
import { unitDisplayName } from '../../public/js/invasion/unit-names.js';

let checks = 0;
const ok = (value, message) => { assert.ok(value, message); checks++; };
const eq = (actual, expected, message) => { assert.deepEqual(actual, expected, message); checks++; };
const near = (actual, expected, message) => ok(Math.abs(actual - expected) < 1e-6, `${message}: ${actual} vs ${expected}`);

const SX = 200, SY = 40, SZ = 120, GROUND = 2;
const spot = (x, z) => ({ x: x + 0.5, y: GROUND, z: z + 0.5 });
const ring = (x, z) => Array.from({ length: 8 }, (_, i) => ({ ...spot(x + i, z), yaw: 0 }));
const mapMeta = {
  id: 'longwatch', dimensions: { sx: SX, sy: SY, sz: SZ },
  spawns: { conquest: { alpha: ring(30, 60), bravo: ring(180, 60) } },
  invasion: { forge: null, lines: [{
    n: 1, name: 'LINE 1', flag: 'E', post: { ...spot(70, 60), radius: 12 }, buildZone: { x0: 70, z0: 20, x1: 130, z1: 100 },
    spawns: [{ side: 'center', x: 160, z: 52, w: 16, d: 14 }], deploy: ring(45, 60), airEntry: [{ x: 180, y: 26, z: 60 }], vehiclePads: [],
  }] },
  conquest: { version: 2, bases: {}, combatArea: { minX: 2, maxX: SX - 2, minZ: 2, maxZ: SZ - 2 }, vehicleSpawns: [],
    flags: [{ id: 'E', name: 'Flag E', ...spot(70, 60), radius: 12, home: 'alpha', spawns: ring(45, 60) }] },
};
const world = {
  dimensions: { sx: SX, sy: SY, sz: SZ },
  getBlock: (x, y, z) => (x < 0 || z < 0 || x >= SX || z >= SZ || y < GROUND ? 1 : 0),
  setBlock: () => false,
  findSpawns: () => [spot(20, 20)],
};
const game = new GameEngine({ mode: 'conquest', conquestVariant: 'invasion', mapMeta, world, broadcast: () => {} });
const policy = game.mode.policy, units = policy.units;
const clear = () => { for (const u of units.list()) units.kill(u, { silent: true }); };
const spawn = (type, opts = {}) => units.spawn(type, 120.5, GROUND, 60.5, { force: true, ...opts });
const hpRule = policy.difficultyRules?.hp ?? 1;

// --- off by default: nothing ascends, nothing is drawn from the seeded stream, rows are unchanged
{
  eq(ELITE_RULES.chance, 0, 'elites are off');
  let draws = 0;
  const rand = units.rand;
  units.rand = () => { draws++; return 0; };
  eq(eliteFor(units, UNIT_DEFS[0], {}), null, 'no roll');
  units.rand = rand;
  const u = spawn('acolyte');
  ok(!u.elite && u.scale === 1 && u.api === units.api, 'ordinary by default');
  eq(draws, 0, 'no rng draw while off');
  eq(encodeUnit(u).length, 11, 'ordinary row is unchanged');
  eq(decodeUnit(encodeUnit(u)).scale, 1);
  units.eliteChance = () => 1;
  ok(spawn('acolyte').elite, 'a raised chance ascends');
  ok(!spawn('acolyte', { elite: false }).elite, 'elite: false always wins');
  units.eliteChance = null;
  clear();
}

// --- every type: spawn, scale of def and zones, health, name, wire
for (const def of UNIT_DEFS) {
  ok(typeof HOOKS[def.id]?.step === 'function' && typeof ELITE_FX[def.id]?.frame === 'function', `${def.id} has hook files`);
  const u = spawn(def.id, { elite: { scale: 1.3, hp: 1.8, damage: 1.3 } });
  ok(u?.elite, `${def.id} spawns ascended`);
  eq(u.maxHp, Math.round(def.hp * hpRule * 1.8), `${def.id} hp`);
  eq(u.body.name, `ASCENDED ${def.name}`);
  const plain = combatHitboxes({ x: 0, y: 0, z: 0, yaw: 0, unitDef: def });
  const big = combatHitboxes({ x: 0, y: 0, z: 0, yaw: 0, unitDef: def, unitScale: 1.3 });
  near(big[0].half[0], plain[0].half[0] * 1.3, `${def.id} zone size`);
  near(big[0].center[1], plain[0].center[1] * 1.3, `${def.id} zone place`);
  const row = encodeUnit(u);
  eq(row.length, u.lean ? 19 : 12); // a deck soldiers can stand on carries its exact pose too
  eq(decodeUnit(row).scale, 1.3, `${def.id} wire scale`);
  for (const zone of u.hpZones) near(u.partHp[zone.id], zone.hp * hpRule * 1.8, `${def.id} part ${zone.id}`);
  clear();
}

// --- pose defs that behaviors swap in stay scaled, on the unit, the body and the rewind history
{
  const u = spawn('stilt', { elite: true }), raw = UNIT_DEFS.find(d => d.id === 'stilt');
  near(u.def.radius, raw.radius * u.scale, 'radius');
  u.def = u.body.unitDef = Object.freeze({ ...raw, ...raw.stances.firing });
  near(u.def.height, raw.stances.firing.height * u.scale, 'swapped u.def is scaled');
  near(unitBounds(u.body).maxY, Math.max(...raw.stances.firing.zones.map(z => z.max[1])) * u.scale, 'swapped body def is scaled');
  u.body.hist.length = 0;
  u.body.record(1);
  u.body.hist[0].unitDef = raw;
  near(unitBounds(u.body.hist[0]).maxY, Math.max(...raw.zones.map(z => z.max[1])) * u.scale, 'history sample is scaled');
  u.hpZones = raw.zones.filter(z => z.hp);
  const before = u.partHp.kneeL;
  units.damage(u, { amount: 100, zone: 'kneeL', cls: 'small' });
  ok(u.partHp.kneeL < before, 'part damage lands after a stance swap');
  clear();
}

// --- damage multiplier and model-space points
{
  const u = spawn('acolyte', { elite: { scale: 1.25, damage: 1.5 } }), o = spawn('acolyte');
  const seen = {}, keep = {};
  for (const name of ['hitscan', 'melee', 'lob', 'explode', 'damageStructure']) {
    keep[name] = units.api[name];
    units.api[name] = (...args) => { seen[name] = args; };
  }
  u.api.hitscan(u, { to: [0, 0, 0], damage: 10 });
  eq(seen.hitscan[1].damage, 15);
  u.api.melee(u, null, { damage: 40 });
  eq(seen.melee[2].damage, 60);
  u.api.lob(u, { to: [0, 0, 0], damage: 20 });
  eq([seen.lob[1].damage, seen.lob[1].structureDamage], [30, 120]);
  u.api.explode(0, 0, 0, { owner: u, damage: 100, structureDamage: 200 });
  eq([seen.explode[3].damage, seen.explode[3].structureDamage], [150, 300]);
  u.api.explode(0, 0, 0, { owner: o, damage: 100 });
  eq(seen.explode[3].damage, 100, 'somebody else’s blast is not multiplied');
  u.api.damageStructure({}, 10, u);
  eq(seen.damageStructure[1], 15);
  o.api.hitscan(o, { to: [0, 0, 0], damage: 10 });
  eq(seen.hitscan[1].damage, 10, 'ordinary units are untouched');
  Object.assign(units.api, keep);
  u.yaw = 0;
  near(u.api.localToWorld(u, [0, 2, 0])[1], u.y + 2.5, 'localToWorld is scaled');
  clear();
}

// --- hooks
{
  const hooks = HOOKS.acolyte, saved = { ...hooks }, calls = [];
  Object.assign(hooks, {
    spawn: (u, api) => { calls.push(['spawn', api === u.api]); },
    step: (u, api, dt) => { calls.push(['step', dt > 0]); },
    damaged: (u, hit, api) => { calls.push(['damaged', hit.amount > 0]); return 7; },
    death: (u, api, hit) => { calls.push(['death', api === u.api]); },
  });
  spawn('acolyte');
  eq(calls, [], 'no hooks for an ordinary unit');
  clear();
  const u = spawn('acolyte', { elite: true });
  eq(calls.shift(), ['spawn', true]);
  u.data._far = false;
  units.step(TICK_MS / 1000);
  ok(calls.some(c => c[0] === 'step' && c[1]), 'step hook');
  calls.length = 0;
  const hp = u.hp;
  units.damage(u, { amount: 20, cls: 'explosive' });
  eq(calls.shift(), ['damaged', true]);
  near(u.hp, hp - 7, 'damaged replaces the amount');
  units.kill(u);
  eq(calls.pop(), ['death', true]);
  Object.assign(hooks, { spawn() { throw new Error('boom'); } });
  const log = console.error;
  console.error = () => {};
  ok(spawn('acolyte', { elite: true })?.alive, 'a throwing hook does not stop the spawn');
  console.error = log;
  Object.assign(hooks, saved);
  clear();
}

// --- debug command
{
  policy.debugEnabled = true;
  const res = policy._debug(parseInvasionAction('inv:debug:elite:hound_120_60'), {});
  ok(res.ok && units.list().length === 1 && units.list()[0].type === 'hound' && units.list()[0].elite, 'inv:debug:elite:<unit>_<x>_<z>');
  clear();
  ok(policy._debug(parseInvasionAction('inv:debug:elite:mite'), {}).ok && units.list()[0]?.elite, 'inv:debug:elite:<unit>');
  clear();
}

// --- the wave director sends some in ascended; killing one pays double
{
  const of = (wave, id = 'stilt', d = 'veteran') => eliteChance(wave, UNIT_DEFS.find(x => x.id === id), INVASION_DIFFICULTIES[d]);
  eq([1, 6, 7, 8, 9, 10, 11, 12].map(w => of(w)), [0, 0, 0.06, 0.09, 0.12, 0.15, 0.18, 0.21], 'share per wave');
  ok(of(12, 'stilt', 'recruit') < of(12) && of(12, 'stilt', 'nightmare') > of(12), 'fewer on recruit, more on nightmare');
  eq([of(12, 'cathedral', 'nightmare'), of(12, 'abbot', 'nightmare')], [0, 0], 'bosses and the miniboss never');
  const line = mapMeta.invasion.lines[0], rand = units.rand;
  const send = (wave, roll, type = 'acolyte') => {
    policy.waves.wave = wave;
    units.rand = () => roll;
    const u = policy.waves.spawnOne(type, line, line.spawns[0]);
    units.rand = rand;
    ok(u, `${type} enters in wave ${wave}`);
    clear();
    return u;
  };
  ok(send(7, 0.04).elite, 'wave 7: a low roll ascends');
  ok(!send(7, 0.15).elite, 'wave 7: a higher roll does not');
  ok(send(11, 0.16).elite, 'wave 11: 18%');
  ok(!send(6, 0.001).elite, 'wave 6: never');
  ok(!send(12, 0.001, 'abbot').elite, 'the miniboss never');
  policy.waves.wave = 0;
  const eco = policy.economy, scale = eco.incomeScale;
  eco.incomeScale = 1;
  eq([eco.onKill({ def: { supply: 50 } }, 1, 1), eco.onKill({ def: { supply: 50 }, elite: {} }, 1, 1)], [50, 100], 'supply for the kill');
  eco.incomeScale = scale;
  eco.reset();
  const paid = [], { award, _state } = policy;
  policy.award = (id, reason, factor) => { paid.push(factor); };
  policy._state = () => ({});
  for (const elite of [false, true]) policy.onUnitKilled(spawn('acolyte', { elite }).body, { id: 'p1', kills: 0 }, 'rifle');
  Object.assign(policy, { award, _state });
  near(paid[1], paid[0] * 2, 'xp for the kill');
  clear();
}

// --- client: same draw calls, scaled root, gold flag on every instance, ASCENDED name
{
  const draw = scale => {
    const view = new UnitView(), u = spawn('acolyte', scale ? { elite: { scale } } : {});
    view.ingest({ t: 1000, rows: [encodeUnit(u)] });
    view.update(0.016, { serverTime: 1000 });
    view.update(1, { serverTime: 1000 });
    for (let i = 0; i < 8; i++) view.update(0.1, { serverTime: 1000 });
    // The first part in the palette (units/field.js): three matrix rows and the look.
    const rec = view.get(u.n), m = view.field.data;
    const out = { draws: view.stats.draws, scale: Math.hypot(m[0], m[4], m[8]), w: m[15], height: rec.def.height, name: unitDisplayName(u.id), ids: UNIT_IDS.length };
    view.dispose();
    clear();
    return out;
  };
  const plain = draw(0), gold = draw(1.3);
  eq(gold.draws, plain.draws, 'no extra draw calls');
  near(Math.round(gold.scale / plain.scale * 100) / 100, 1.3, 'drawn 1.3x');
  ok(gold.w >= ELITE_FLAG && plain.w < ELITE_FLAG - 0.5, 'gold flag');
  ok(gold.height > plain.height * 1.29, 'client def is scaled');
  ok(gold.name.startsWith('ASCENDED '), `name: ${gold.name}`);
}

console.log(`invasion elite: ${checks} checks passed`);
