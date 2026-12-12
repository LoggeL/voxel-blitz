// QV-6: drive the actual bot and server tick, including ammo, collision and Gun Game promotion.
import assert from 'node:assert/strict';
import { attachBots } from '../server/bots.js';
import { bestWeaponFor } from '../server/bot-vehicle-combat.js';
import { GameEngine } from '../server/game.js';
import { TICK_MS } from '../server/protocol/admission.js';
import { WEAPON_IDS } from '../shared/combatmath.js';
import { QUARRY_RULES, quarryProfile } from '../shared/quarry-rules.js';
import { GROUND, CONCRETE, BRICK, AIR, WOOD, METAL } from '../shared/worlddata.js';

const slot = WEAPON_IDS.indexOf('quarry');
const spawn = { x: 40.5, y: GROUND + 1.02, z: 60.5, index: 0 };

function run({ mode = 'fun', distance = 11, material = BRICK, locked = false } = {}, exercise) {
  const events = [], cells = new Map();
  const world = {
    meta: { id: 'foundry', spawns: { fun: [spawn] } },
    getBlock: (x, y, z) => y <= GROUND ? CONCRETE : cells.get(`${x},${y},${z}`) ?? AIR,
    setBlock(x, y, z, type) {
      if (locked) return false;
      cells.set(`${x},${y},${z}`, type);
      return true;
    },
    heightAt: () => GROUND,
  };
  const wall = (z, height, block) => {
    for (let x = 35; x <= 45; x++) for (let y = GROUND + 1; y <= GROUND + height; y++) cells.set(`${x},${y},${z}`, block);
  };
  const coverZ = 60 - Math.min(distance - 2, 14);
  wall(coverZ, 1, material);
  const game = new GameEngine({ world, mode, broadcast: tick => events.push(...tick.events) });
  game.now = 100000;
  if (mode === 'gungame') game.mode.policy.weaponOrder = ['quarry', 'knife'];
  const bots = attachBots(game, 1, { difficulties: new Map([['bot-0', 'hard']]) });
  try {
    game.addClient('human', 'Human');
    const bot = game.entities.get('bot-0'), target = game.entities.get('human'), brain = bots.brains[0];
    Object.assign(bot, { ...spawn, weapon: slot, pitch: 0, yaw: 0, deployT: 0, spawnProtectedUntil: 0, grounded: true });
    Object.assign(target, { ...spawn, z: spawn.z - distance, spawnProtectedUntil: 0, grounded: true });
    Object.assign(brain, { lastLives: bot.lives, spawnSwitchPending: false, skill: 1 });
    const advance = (ms, until = () => false) => {
      for (let elapsed = 0; elapsed < ms && !until(); elapsed += TICK_MS) game.step(TICK_MS);
    };
    const first = kind => events.find(e => e.kind === kind && e.id === bot.id);
    exercise({ game, bot, target, events, wall, coverZ, advance, first });
  } finally { bots.dispose(); game.stop(); }
}

// A heavy block needs a different holdover than a light one. A moving, strafing
// bot must let go of a paid final core even when there's no cell left to reload.
for (const material of [METAL, WOOD]) run({ material, distance: 16 }, ({ game, bot, target, advance, first }) => {
  bot.mag[slot] = 1;
  bot.reserve[slot] = 0;
  advance(2000, () => !!first('quarryGrab'));
  const grab = first('quarryGrab');
  assert.equal(grab?.block, material);
  assert.equal(game.world.getBlock(...grab.o.map(Math.floor)), AIR);
  assert.equal(bot.quarryBlock, material);
  assert.equal(bot.mag[slot], 0);
  assert.equal(bot.reloading, false);
  assert.ok(bot.chargeT >= QUARRY_RULES.chargeMs);
  const grabPitch = bot.pitch, grabTime = game.now;
  const hull = { kind: 'hull', armor: 'light' };
  assert.equal(bestWeaponFor(bot, [slot], hull, 16), slot, 'Conquest treats the paid final core as loaded');
  advance(750, () => !!first('projectileLaunch'));
  const shot = first('projectileLaunch');
  assert.equal(shot?.type, 'quarry');
  assert.ok(game.now - grabTime >= 185, 'the pull animation has time to reach the wielder');
  assert.equal(shot.block, material);
  assert.ok(Math.abs(Math.hypot(...shot.v) - quarryProfile(material).speed) < 0.02);
  assert.ok(bot.pitch > grabPitch, 'the bot turned back up off the low cover');
  assert.equal(bot.mag[slot], 0);
  assert.equal(bot.quarryBlock, 0);
  assert.equal(bestWeaponFor(bot, [slot], hull, 16), null, 'the empty tool is no longer an option');
  advance(800, () => target.hp < 100);
  assert.ok(target.hp < 100, 'the core reaches the observed target');
});

// The contact starts moving after the bot has committed to the patch. Measuring
// the launch against the current position distinguishes a lead from a lucky hit.
run({ material: METAL, distance: 12 }, ({ game, bot, target, advance, first }) => {
  bot.mag[slot] = 1;
  bot.reserve[slot] = 0;
  advance(1500, () => bot.chargeT > 25);
  assert.ok(bot.charging && !bot.quarryBlock);
  game.applyInput(target.id, { yaw: 0, pitch: 0, keys: { r: true } });
  advance(1000, () => !!first('projectileLaunch'));
  const shot = first('projectileLaunch');
  assert.equal(shot?.block, METAL);
  const crossing = (target.z - shot.o[2]) / shot.v[2];
  assert.ok(target.vx > 0 && shot.o[0] + crossing * shot.v[0] > target.x + 0.5, 'the core leads the strafe');
  advance(500, () => target.hp < 100);
  assert.ok(target.hp < 100, 'the crossing contact is hit by the first core');
});

run({ mode: 'gungame' }, ({ bot, events, advance }) => {
  advance(5000, () => bot.score === 1);
  assert.deepEqual(events.filter(e => e.kind === 'projectileLaunch').slice(0, 2).map(e => e.block), [BRICK, AIR],
    'after the initial grab the bot follows up with a pressure tap');
  assert.equal(bot.score, 1);
  assert.equal(WEAPON_IDS[bot.weapon], 'knife');
});

run({ mode: 'gungame', material: AIR, distance: 41 }, ({ bot, advance, first }) => {
  bot.mag[slot] = bot.reserve[slot] = 0;
  assert.ok(bot.infiniteMagazines);
  advance(1100, () => bot.reloading);
  assert.ok(bot.reloading, 'Gun Game can reload with no spare pack');
  advance(7000, () => bot.score === 1);
  assert.equal(first('projectileLaunch')?.block, AIR);
  assert.equal(bot.score, 1, 'a distant target on open ground cannot stall progression');
});

run({ locked: true }, ({ bot, advance, first }) => {
  advance(2200, () => !!first('projectileLaunch'));
  assert.equal(first('quarryGrab'), undefined);
  assert.equal(first('projectileLaunch')?.block, AIR, 'an unsuccessful grab falls back to a tap');
  assert.equal(bot.mag[slot], bot.def.magSize - 1);
});

run({}, ({ bot, advance, first, wall, coverZ }) => {
  advance(1500, () => bot.chargeT > 100);
  assert.ok(bot.charging);
  wall(coverZ, 1, AIR);
  advance(800, () => !!first('projectileLaunch'));
  assert.equal(first('projectileLaunch')?.block, AIR, 'lost cover does not turn the bot into a floor excavator');
});

run({}, ({ bot, advance, first, wall }) => {
  advance(2000, () => !!bot.quarryBlock);
  assert.equal(bot.quarryBlock, BRICK);
  wall(55, 4, METAL);
  advance(TICK_MS);
  assert.equal(bot.charging, false, 'a contact hidden by a new wall loses fire permission immediately');
  assert.equal(bot.quarryBlock, 0);
  assert.equal(first('projectileLaunch'), undefined);
  assert.equal(bot.mag[slot], bot.def.magSize - 1, 'cancelled excavation stays paid');
});

console.log('QUARRY bots: visible cover, material flight, moving contact, last cell, failed grabs, sight loss and Gun Game passed.');
