#!/usr/bin/env node
// Invasion, the player side, on the real longwatch map: respawn stays at the front, heavy hulls park 60 m behind
// their post, crates fill the whole belt, defence structures give their builder no hit marker, a gunship flies
// forward and a tank wedged in a crater is hauled out. Seconds.
//   node tools/invasion/player-side-test.mjs
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { GameEngine } from '../../server/game.js';
import { TICK_MS } from '../../server/protocol/admission.js';
import { evHit } from '../../server/protocol/events.js';
import { STRUCTURE_WEAPONS } from '../../server/modes/conquest/invasion/units/body.js';
import { supplyDefender } from '../../server/modes/conquest/invasion/supply.js';
import { CORE_RULES } from '../../server/modes/conquest/invasion/pickups.js';
import ammo, { AMMO_SPEC } from '../../server/modes/conquest/invasion/structures/kinds/ammo.js';
import { WEAPON_IDS } from '../../shared/combatmath.js';
import { KIT_MENU_ORDER, kitLoadout, reserveUnitsPerMagazine } from '../../shared/conquest-kits.js';
import { INVASION_RULES } from '../../shared/invasion/rules.js';
import { loadLongwatch } from './map-preview.mjs';

let checks = 0;
const ok = (value, message) => { assert.ok(value, message); checks++; };
const eq = (actual, expected, message) => { assert.deepEqual(actual, expected, message); checks++; };

const { world, meta } = loadLongwatch();
const game = new GameEngine({ mode: 'conquest', conquestVariant: 'invasion', mapMeta: meta, world, broadcast: () => {} });
const policy = game.mode.policy, units = policy.units, vehicles = game.vehicles;
policy.debugEnabled = true;
const run = ms => { for (let t = 0; t < ms - 1e-6; t += TICK_MS) game.step(TICK_MS); };
game.addClient('p1', 'p1');
const human = game.entities.get('p1');
policy.beginLive?.();
run(600);
policy.waves.wave = 6; policy.waves.phase = 'build'; policy.waves.phaseEndsAt = Infinity;
run(1500);

// --- heavy hulls park well behind the post -------------------------------------------------------
for (const line of meta.invasion.lines) {
  for (const pad of line.vehiclePads) {
    if (pad.type !== 'tank' && pad.type !== 'helicopter') continue;
    ok(Math.hypot(pad.x - line.post.x, pad.z - line.post.z) >= 60, `line ${line.n}: the ${pad.type} pad is 60 m or more behind the post`);
  }
}

// --- respawn: a pressed front is still the front ------------------------------------------------
{
  const front = policy.lines.frontLine().def.deploy, real = policy._threatDistance.bind(policy);
  const far = units.spawn('mite', front[0].x + 300, 60, front[0].z, { force: true });
  ok(far, 'a unit is about, so deploy points are checked');
  const gap = INVASION_RULES.deploy.pressedRadius;
  policy._threatDistance = (x, z) => (front.slice(0, 2).some(p => p.x === x && p.z === z) ? gap + 2 : 1);
  const pressed = policy.hqPool(human);
  ok(pressed.length === 2 && pressed.every(p => front.includes(p)), 'points with a gap stay in use while the rest are overrun');
  policy._threatDistance = () => 1;
  ok(!policy.hqPool(human).some(p => front.includes(p)), 'a front with no gap at all sends soldiers one line west');
  policy._threatDistance = real;
  units.kill(far, { silent: true });
  // A deploy screen left to time out re-deploys at the front, whatever line was picked before.
  const state = policy.deploy.state(human.id);
  state.lastValid = { spawn: 'flag:C', kit: 'assault', variant: 0, gadget: 0 };
  policy.onPlayerDeath(human, null, {});
  eq(state.lastValid.spawn, 'hq', 'a remembered rear line is not the timeout fallback');
}

// --- supply: a medium crate fills the belt, the sidearm included ----------------------------------
{
  const medium = CORE_RULES.tiers[2];
  for (const kit of KIT_MENU_ORDER) {
    const l = kitLoadout(kit), side = WEAPON_IDS.indexOf(l.sidearm);
    ok(medium.mags * reserveUnitsPerMagazine(l.primary) >= l.reserve[l.weapon], `${kit}: a medium core fills the main weapon`);
    ok(medium.sidearm * reserveUnitsPerMagazine(l.sidearm) >= l.reserve[side], `${kit}: and the sidearm`);
    ok(medium.grenades >= Math.max(...l.grenades), `${kit}: and the grenades`);
  }
  const empty = p => { policy.roles.applyLoadout(p, 'assault', 0, 0); p.reserve.fill(0); p.grenades.fill(0); };
  Object.assign(human, { state: 'alive', vehicleId: null });
  empty(human);
  const l = kitLoadout('assault'), side = WEAPON_IDS.indexOf(l.sidearm);
  const given = supplyDefender(policy, human, { mags: medium.mags, grenades: medium.grenades, sidearm: medium.sidearm, gadgetRound: true });
  eq(human.reserve[l.weapon], l.reserve[l.weapon], 'the main weapon is full');
  eq(human.reserve[side], l.reserve[side], 'the sidearm is full');
  eq(human.grenades, l.grenades.map(n => Math.min(n, medium.grenades)), 'grenades are back');
  ok(given.any && given.sidearm > 0, 'the grant reports the sidearm');
  // The AMMO CRATE does it on arrival, not a magazine per two seconds.
  empty(human);
  const crate = { building: false, y: human.y, bounds: { x0: human.x, x1: human.x, z0: human.z, z1: human.z }, data: { served: new Map(), pulseAt: 0 } };
  const ctx = { engine: { now: 1000, entities: new Map([[human.id, human]]) }, policy, fx() {} };
  ammo.tick(crate, 0.05, ctx);
  eq([human.reserve[l.weapon], human.reserve[side]], [l.reserve[l.weapon], l.reserve[side]], 'the crate fills primary and sidearm at once');
  empty(human);
  ctx.engine.now += AMMO_SPEC.pulseMs;
  ammo.tick(crate, 0.05, ctx);
  ok(human.reserve[l.weapon] <= reserveUnitsPerMagazine(l.primary), 'and then trickles until the next fill');
  // A fresh life carries the kit maximum.
  policy.roles.applyLoadout(human, 'assault', 0, 0);
  eq([human.mag, human.reserve, human.grenades], [l.mag, l.reserve, l.grenades], 'a respawn is issued at the kit maximum');
}

// --- defence structures: kills and hits credit the builder but carry no marker ----------------------
{
  const unit = units.spawn('mite', 600, 60, 60, { force: true }), mite = units.body(unit.id);
  mite.takeDamage(1, false, human, 'mgturret');
  eq(evHit('p1', mite.id, 1, false, [0, 0, 0], mite.lastDamage).sf, 1, 'a turret hit is flagged for the client');
  mite.takeDamage(1, false, human, 'rifle');
  eq(evHit('p1', mite.id, 1, false, [0, 0, 0], mite.lastDamage).sf, undefined, 'a rifle hit is not');
  units.kill(unit, { silent: true });
  const kinds = new URL('../../server/modes/conquest/invasion/structures/kinds/', import.meta.url);
  for (const file of readdirSync(kinds)) {
    for (const [, key] of readFileSync(new URL(file, kinds), 'utf8').matchAll(/weapon: '([a-z]+)'/g)) ok(STRUCTURE_WEAPONS.has(key), `${file}: ${key} is a structure weapon`);
  }
}

// --- the gunship flies forward -------------------------------------------------------------------
const drive = (v, seconds, input) => {
  for (let t = 0; t < seconds * 1000 - 1e-6; t += TICK_MS) {
    human.input = { seq: ++drive.seq, keys: {}, yaw: -Math.PI / 2, pitch: 0, vehicleControlId: v.id, vehicleControlSeatId: 'driver', ...input };
    game.step(TICK_MS);
  }
};
drive.seq = 0;
const board = v => {
  Object.assign(human, { x: v.x, y: v.y, z: v.z + 2.5, state: 'alive', hp: 100, spawnProtected: false, spawnProtectedUntil: 0 });
  ok(vehicles.enter(human, v.id), `boarded ${v.id}`);
};
{
  const heli = [...vehicles.vehicles.values()].find(v => v.type === 'gunship' && v.hp > 0 && !v.padInactive);
  ok(heli, 'an active rear pad holds a gunship');
  eq(heli.type, 'gunship', 'the rear helipad holds a gunship');
  board(heli);
  drive(heli, 3, { vehicleLift: 1, vehicleThrottle: 0 });
  const x0 = heli.x;
  drive(heli, 3, { vehicleThrottle: 1, vehicleLift: 0 });
  ok(heli.x - x0 > 5 && heli.hp > 0, `it flies forward (${(heli.x - x0).toFixed(0)} m in 3 s)`);
  vehicles.exit?.(human);
}

// --- a tank in a crater is hauled out ---------------------------------------------------------------
{
  const tank = [...vehicles.vehicles.values()].find(v => v.type === 'tank' && v.hp > 0 && !v.padInactive);
  ok(tank, 'an active rear pad holds a tank');
  // Stage on the flat plateau ahead of Staustufe so the test crater sits on level ground.
  Object.assign(tank, { x: 288.5, y: 47.02, z: 160.5, yaw: -Math.PI / 2 });
  board(tank);
  const ground = Math.floor(tank.y), cx = Math.floor(tank.x) + 10, cz = Math.floor(tank.z), R = 6;
  for (let x = cx - R; x <= cx + R; x++) for (let z = cz - R; z <= cz + R; z++) for (let y = ground - R; y < ground; y++) {
    if ((x + 0.5 - cx - 0.5) ** 2 + (y + 0.5 - ground) ** 2 + (z + 0.5 - cz - 0.5) ** 2 <= R * R) world.setBlock(x, y, z, 0);
  }
  tank.yaw = -Math.PI / 2;
  let deepest = tank.y;
  for (let i = 0; i < 80; i++) {
    drive(tank, 0.25, { vehicleThrottle: 1, vehicleSteer: 0, yaw: tank.yaw });
    deepest = Math.min(deepest, tank.y);
    if (deepest < ground - 2 && tank.x > cx + R + 2 && tank.y >= ground - 1) break;
  }
  ok(deepest < ground - 2, `the tank fell into the crater (${deepest.toFixed(1)} vs ${ground})`);
  ok(tank.x > cx + R && tank.y >= ground - 1, `and drove out the far side (x ${tank.x.toFixed(1)}, rim ${cx + R})`);
}

console.log(`player-side-test: ${checks} checks passed`);
