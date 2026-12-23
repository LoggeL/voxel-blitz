#!/usr/bin/env node
// Invasion loadouts on the real longwatch map: what a deploy message may carry, that the server issues the free
// belt, gates it by level, keeps it through resupply and refuses calls that stayed at home, that other modes ignore
// all of it, and the model behind the belt of the deploy screen. Seconds.
//   node tools/invasion/loadout-test.mjs
import assert from 'node:assert/strict';
import { GameEngine } from '../../server/game.js';
import { TICK_MS, parseConquestIntent } from '../../server/protocol/admission.js';
import { supplyDefender } from '../../server/modes/conquest/invasion/supply.js';
import { WEAPON_IDS } from '../../shared/combatmath.js';
import { KITS } from '../../shared/conquest-contract.js';
import { BELT_PRIMARIES, beltOf, beltVariant, kitLoadout, loadoutUnlockLevel, normalizeVariant } from '../../shared/conquest-kits.js';
import { GRENADE_TYPE_IDS } from '../../shared/grenade-rules.js';
import {
  CALL_IDS, DEFAULT_CALLS, DEFAULT_LOADOUTS, LOADOUT_CALLS, LOADOUT_GEAR, LOADOUT_GRENADES, LOADOUT_PRIMARIES,
  normalizeLoadout, packCalls, parseLoadout, unpackCalls,
} from '../../shared/invasion/loadout.js';
import { SUPPORT_CALLS } from '../../shared/invasion/rules.js';
import { loadLongwatch } from './map-preview.mjs';

let checks = 0;
const ok = (value, message) => { assert.ok(value, message); checks++; };
const eq = (actual, expected, message) => { assert.deepEqual(actual, expected, message); checks++; };

// --- the rules --------------------------------------------------------------------------------
{
  for (const primary of BELT_PRIMARIES) for (const { id: grenade } of LOADOUT_GRENADES) {
    const variant = beltVariant(primary, grenade), belt = beltOf(variant);
    eq([belt.primary, belt.grenade, normalizeVariant(variant)], [primary, grenade, variant], `${primary} with ${grenade} survives its number`);
  }
  eq([beltOf(0), beltOf(1), beltOf(9999), beltVariant('revolver', 'frag'), beltVariant('rifle', 'beacon')], [null, null, null, null, null], 'a kit variant is no belt');
  for (const item of LOADOUT_GEAR) {
    ok(item.name && item.hint && item.level >= 1, `${item.id} has a name, a hint and a level`);
    ok(item.gadget === 0 || KITS[item.kit].gadgets[item.gadget], `${item.kit} has gadget ${item.gadget}`);
  }
  ok(LOADOUT_PRIMARIES.some(p => p.level === 1) && LOADOUT_GEAR.some(g => g.level === 1), 'there is something for level 1');
  for (const loadout of DEFAULT_LOADOUTS) eq(normalizeLoadout(loadout, 1), { ...loadout, calls: [...loadout.calls] }, 'a default loadout is open from the start');
  const mended = normalizeLoadout({ primary: 'lance', grenade: 'x', gear: 'ordnance', calls: ['bell', 'bell', 'nope'] }, 4);
  eq([mended.primary, mended.grenade, mended.gear, mended.calls.length, mended.calls[0]], ['rifle', 'frag', 'rocket', LOADOUT_CALLS, 'bell'], 'a stored loadout is made whole');
  eq(new Set(mended.calls).size, LOADOUT_CALLS, 'without a call twice');
  eq(unpackCalls(packCalls(mended.calls)), mended.calls, 'the wire form of the calls');
}

// --- the wire ----------------------------------------------------------------------------------
const loadout = { primary: 'lmg', grenade: 'smoke', calls: ['bell', 'emp', 'napalm', 'hornets'] };
{
  const parsed = parseConquestIntent({ deploy: { spawn: 'hq', kit: 'medic', gadget: 0, loadout } });
  eq([parsed?.type, parsed?.loadout], ['deploy', loadout], 'a loadout travels with the deploy');
  eq(parseConquestIntent({ deploy: { spawn: 'hq', kit: 'medic' } })?.loadout, undefined, 'and may be missing');
  const bad = [{ ...loadout, primary: 'revolver' }, { ...loadout, grenade: 'beacon' }, { ...loadout, calls: ['bell'] }, { ...loadout, calls: ['bell', 'bell', 'emp', 'lance'] },
    { ...loadout, calls: ['bell', 'emp', 'lance', 'nuke'] }, { ...loadout, extra: 1 }, [], 'lmg', null];
  for (const raw of bad) eq([parseLoadout(raw), parseConquestIntent({ deploy: { spawn: 'hq', kit: 'medic', loadout: raw } })], [null, null], `refused: ${JSON.stringify(raw)}`);
  eq(parseConquestIntent({ deploy: { spawn: 'hq', kit: 'medic', variant: beltVariant('lance', 'frag') } }), null, 'a client cannot name a belt by its number');
}

// --- the match ---------------------------------------------------------------------------------
const { world, meta } = loadLongwatch();
let last = null;
const events = [];
const game = new GameEngine({ mode: 'conquest', conquestVariant: 'invasion', mapMeta: meta, world, broadcast: snap => { last = snap; events.push(...snap.events); } });
const policy = game.mode.policy;
policy.debugEnabled = true;
const run = ms => { for (let t = 0; t < ms - 1e-6; t += TICK_MS) game.step(TICK_MS); };
game.addClient('p1', 'p1');
game.addClient('p2', 'p2');
const p1 = game.entities.get('p1'), p2 = game.entities.get('p2');
policy.beginLive?.();
policy.waves.wave = 3; policy.waves.phase = 'build'; policy.waves.phaseEndsAt = Infinity;
run(200);
const deploy = (player, fields) => {
  if (player.state !== 'dead') { policy.onPlayerDeath(player, null, {}); player.state = 'dead'; player.hp = 0; player.respawnAt = game.mode.policy.now; }
  const sent = game.mode.conquestIntent(player, { type: 'deploy', spawn: 'hq', kit: 'assault', variant: 0, gadget: 0, ...fields });
  for (let i = 0; i < 400 && player.state !== 'alive'; i++) game.step(TICK_MS);
  return sent;
};
const slot = id => GRENADE_TYPE_IDS.indexOf(id);
const call = (player, id) => policy.invasionAction(player, { type: 'call', id, x: Math.floor(player.x) + 20, y: Math.floor(player.y), z: Math.floor(player.z), yaw: 0 });

ok(deploy(p1, { kit: 'medic', loadout }), 'the deploy is accepted');
eq([p1.state, p1.weapon], ['alive', WEAPON_IDS.indexOf('lmg')], 'the medic carries the machine gun');
eq(p1.grenades.map((n, i) => (n ? GRENADE_TYPE_IDS[i] : null)).filter(Boolean), ['smoke'], 'and smoke only');
eq(policy.roles.kitOf(p1), 'medic', 'but is still a medic');
deploy(p2, { kit: 'support' });
eq(p2.weapon, kitLoadout('support', 0, 0).weapon, 'a deploy without a loadout gets the class as it is');

// Resupply knows the belt.
{
  const full = kitLoadout('medic', beltVariant('lmg', 'smoke'), 0);
  p1.reserve.fill(0); p1.grenades.fill(0);
  supplyDefender(policy, p1, { mags: 99, grenades: 9, sidearm: 99 });
  eq([p1.reserve[full.weapon], p1.grenades[slot('smoke')], p1.grenades[slot('frag')]], [full.reserve[full.weapon], full.grenades[slot('smoke')], 0], 'a crate fills what the belt holds');
}

// Calls: only the four that came along, everybody sees whose they are.
{
  policy.economy.set(20000);
  run(100);
  const belts = last.match.conquest.invasion.belts;
  eq([unpackCalls(belts.p1), unpackCalls(belts.p2)], [loadout.calls, [...DEFAULT_CALLS]], 'the snapshot names the calls of every human');
  for (const id of CALL_IDS) {
    const result = call(p1, id);
    if (loadout.calls.includes(id)) ok(result.reason !== 'belt', `${id} is on the belt (${result.reason ?? 'ok'})`);
    else eq([result.ok, result.reason], [false, 'belt'], `${id} stayed at home`);
  }
  // A new pick counts from the next life on.
  p1.state = 'dead';
  game.mode.conquestIntent(p1, { type: 'deploy', spawn: 'hq', kit: 'medic', variant: 0, gadget: 0, loadout: { ...loadout, calls: [...DEFAULT_CALLS] } });
  eq(policy.callsOf('p1'), loadout.calls, 'a body that is picked up again keeps its calls');
  p1.state = 'alive';
}

// Levels: the server refuses, whatever the client believed.
{
  events.length = 0;
  p2.careerLevel = 2;
  eq(loadoutUnlockLevel('medic', beltVariant('lance', 'frag')), 9, 'the lance needs level 9');
  p2.state = 'dead'; p2.respawnAt = Infinity;
  eq(game.mode.conquestIntent(p2, { type: 'deploy', spawn: 'hq', kit: 'medic', variant: 0, gadget: 0, loadout: { ...loadout, primary: 'lance' } }), false, 'a locked primary is refused');
  run(100);
  const refusal = events.find(e => e.kind === 'deploy_refused' && e.id === 'p2');
  eq([refusal?.reason, refusal?.level], ['locked', 9], 'and the refusal names the level');
}

// ADRENALINE pays for machines, in the grenade of the belt and not twice in a row.
{
  deploy(p1, { kit: 'assault', loadout: { ...loadout, grenade: 'pulse' } });
  p1.grenades.fill(0);
  const drop = () => { const u = policy.units.spawn('acolyte', p1.x + 12, p1.y, p1.z, { force: true }); policy.onUnitKilled(u.body, p1, 'rifle'); };
  drop();
  eq(p1.grenades[slot('pulse')], 1, 'a machine gives a grenade back');
  drop();
  eq(p1.grenades[slot('pulse')], 1, 'the next one has to wait');
}

// Conquest proper never hears of it.
{
  const plain = new GameEngine({ mode: 'conquest', mapMeta: meta, world, broadcast: () => {} });
  plain.addClient('c', 'c');
  const c = plain.entities.get('c');
  plain.mode.policy.beginLive?.();
  plain.step(TICK_MS);
  c.state = 'dead';
  ok(plain.mode.conquestIntent(c, { type: 'deploy', spawn: 'hq', kit: 'medic', variant: 1, gadget: 0, loadout }), 'the deploy is fine');
  eq(plain.mode.policy.deploy.state('c').variant, 1, 'and stays a class with its own primary');
}

// --- the belt on the deploy screen --------------------------------------------------------------
{
  const { beltModel, newPieces, withPiece } = await import('../../public/js/ui/conquest/loadout-belt.js');
  const mine = { primary: 'rifle', grenade: 'frag', gear: 'rocket', calls: [...DEFAULT_CALLS] };
  const model = beltModel({ loadout: mine, level: 4, invasion: { belts: { p1: packCalls(loadout.calls), me: packCalls(mine.calls) }, calls: { bell: { cost: 77 } } },
    players: [{ id: 'p1', name: 'Ada' }, { id: 'me', name: 'Me' }], selfId: 'me' });
  eq(model.map(p => p.label), ['PRIMARY', 'GRENADES', 'GEAR', 'CALL 1', 'CALL 2', 'CALL 3', 'CALL 4'], 'seven places');
  for (const place of model) {
    eq(place.items.filter(i => i.selected).map(i => i.id), [place.value], `${place.label}: one piece is up`);
    ok(place.items.every(i => i.name && i.hint && (i.image || i.icon || i.emblem)), `${place.label}: every piece has a name, a line and a picture`);
  }
  eq(model[0].items.filter(i => !i.unlocked).map(i => i.lockText), LOADOUT_PRIMARIES.filter(p => p.level > 4).map(p => `LV ${p.level}`), 'locked primaries name their level');
  const bell = model[3].items.find(i => i.id === 'bell');
  eq([bell.note, bell.cost], ['ADA', 77], 'a call shows who has it and what the server asks for it');
  eq(model[3].items.length, Object.keys(SUPPORT_CALLS).length, 'all calls are on offer');
  eq(withPiece(mine, 'call0', DEFAULT_CALLS[2]).calls, [DEFAULT_CALLS[2], DEFAULT_CALLS[1], DEFAULT_CALLS[0], DEFAULT_CALLS[3]], 'a call already on the belt trades places');
  eq(newPieces(['pyro']).map(p => p.id), ['flamethrower', 'firesuit'], 'level 3 opens a weapon and a piece of gear');
}

console.log(`Invasion loadouts: ${checks} checks ok`);
