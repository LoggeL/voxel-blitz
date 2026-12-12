import assert from 'node:assert/strict';
import { WEAPONS, WEAPON_IDS } from '../shared/combatmath.js';
import { AIR, WOOD } from '../shared/world/blocks.js';
import { QUARRY_RULES } from '../shared/quarry-rules.js';
import { PlayerEntity } from '../server/sim/player.js';
import { resolveWeaponIntent } from '../server/sim/combat.js';
import { updateTimers } from '../server/sim/movement.js';
import { ProjectileSystem, MAX_ACTIVE_PROJECTILES } from '../server/sim/projectiles.js';

const slot = WEAPON_IDS.indexOf('quarry');
const def = WEAPONS.quarry;
assert.equal(slot, 14);
assert.equal(def.magSize, 6);
assert.equal(def.spareMags, 4);
assert.ok(!def.chamber);
assert.equal(def.charge.ms, QUARRY_RULES.chargeMs);
assert.equal(def.charge.holdMaxMs, QUARRY_RULES.holdMaxMs);

function fixture(mag = def.magSize, reserve = def.spareMags) {
  const p = new PlayerEntity('owner', 'Owner', { x: 8.5, y: 1, z: 8.5 });
  Object.assign(p, { yaw: 0, pitch: 0, weapon: slot, deployT: 0, grounded: true });
  p.mag[slot] = mag;
  p.reserve[slot] = reserve;
  const events = [], room = new ProjectileSystem();
  let cell = WOOD;
  const ctx = {
    entities: new Map([[p.id, p]]), now: 0, blockHp: new Map(),
    canFire: () => p.state === 'alive', canUseWeapon: () => true,
    pushEvent: e => events.push(e), pushBlockDelta() {},
    getBlock: (x, y, z) => x === 8 && y === 2 && z === 4 ? cell : AIR,
    setBlock: (_x, _y, _z, value) => { cell = value; },
    solidAt: (...args) => ctx.getBlock(...args) !== AIR,
    launchQuarry: (player, dir, block) => room.launchQuarry(player, ctx, dir, block),
  };
  const act = (wantFire, extra = {}, dt = 0.02) => {
    p.input = { wantFire, ...extra };
    ctx.now += dt * 1000;
    updateTimers(p, dt);
    resolveWeaponIntent(p, dt, ctx);
  };
  const grab = () => {
    act(true);
    for (let n = 0; n < QUARRY_RULES.chargeMs / 20; n++) act(true);
    assert.equal(p.quarryBlock, WOOD);
    assert.equal(p.mag[slot], mag - 1);
    assert.equal(cell, AIR);
  };
  const launches = () => events.filter(e => e.kind === 'projectileLaunch').map(e => e.block);
  return { p, ctx, room, act, grab, launches, events };
}

// The captured block is already paid for. A visually empty pack can still
// release that one block, but cannot repeat until a fresh pack arrives.
{
  const { p, act, grab, launches } = fixture(1, 0);
  grab();
  act(true);
  assert.equal(p.mag[slot], 0);
  assert.equal(p.quarryBlock, WOOD);
  act(false);
  assert.equal(p.mag[slot], 0);
  assert.equal(p.quarryBlock, AIR);
  assert.deepEqual(launches(), [WOOD]);
  act(false, {}, 0.6);
  act(true);
  act(false);
  assert.deepEqual(launches(), [WOOD]);
}

for (const [label, interrupt] of [
  ['swap', ({ act }) => act(true, { switchTo: WEAPON_IDS.indexOf('rifle') })],
  ['grenade', ({ act }) => act(false, { grenadeHandling: true })],
  ['medkit', ({ p, act }) => { p.medkit.active = true; act(false); }],
  ['vault', ({ p, act }) => { p.vault = {}; act(false); }],
  ['melee', ({ p, act }) => { p.quickMeleeQueued = { yaw: 0, pitch: 0 }; act(false); }],
  ['deploy', ({ p, act }) => { p.deployT = 1; act(false); }],
  ['phase lock', ({ ctx, act }) => { ctx.canFire = () => false; act(false); }],
  ['lost input', ({ p, ctx }) => { p.input = null; resolveWeaponIntent(p, 0.02, ctx); }],
]) {
  const f = fixture();
  f.grab();
  interrupt(f);
  assert.equal(f.p.quarryBlock, AIR, label);
  assert.equal(f.p.charging, false, label);
  assert.equal(f.p.charge, 0, label);
  assert.equal(f.p.mag[slot], def.magSize - 1, label + ' never refunds a harvested cell');
  assert.equal(f.p.reserve[slot], def.spareMags);
  assert.deepEqual(f.launches(), [], label + ' never fires a dropped core');
}

{
  const { p, act, launches } = fixture();
  p.vault = {};
  p.fireEdgeQueued = true;
  p.fireAimQueued = { yaw: 0, pitch: 0 };
  act(false);
  p.vault = null;
  act(false);
  assert.deepEqual(launches(), [], 'a blocked tap cannot turn into a delayed pulse');
  assert.equal(p.mag[slot], def.magSize);
  assert.equal(p.fireAimQueued, null);
}

{
  const { p, act, grab, launches } = fixture();
  grab();
  act(true, { reload: true, reloadId: 1 });
  assert.equal(p.quarryBlock, AIR);
  assert.equal(p.mag[slot], 0);
  assert.equal(p.reloadAck, 1);
  assert.equal(p.reloadState.seconds, def.tacTime);
  act(false, {}, def.tacTime);
  assert.equal(p.mag[slot], def.magSize);
  assert.equal(p.reserve[slot], def.spareMags - 1);
  assert.deepEqual(launches(), []);
  act(true);
  act(false);
  assert.deepEqual(launches(), [AIR], 'the new pack contains no old block');
}

for (const empty of [true, false]) {
  const { p, room, act, grab, launches } = fixture();
  if (empty) act(true); else grab();
  for (let i = 0; i < MAX_ACTIVE_PROJECTILES; i++) room.active.set(i, {});
  act(false);
  assert.equal(p.mag[slot], def.magSize - (empty ? 0 : 1), 'budget refusal refunds only an unspent air pulse');
  assert.equal(p.quarryBlock, AIR);
  assert.deepEqual(launches(), []);
}

{
  const { p, act, launches } = fixture();
  for (let pack = 0; pack <= def.spareMags; pack++) {
    for (let i = 0; i < def.magSize; i++) {
      act(true);
      act(false);
      assert.equal(p.mag[slot], def.magSize - i - 1);
      act(false, {}, 60 / def.rpm);
    }
    act(false, { reload: true, reloadId: pack + 1 });
    if (pack < def.spareMags) {
      assert.equal(p.reloadState.seconds, def.reloadTime);
      act(false, {}, def.reloadTime);
      assert.equal(p.mag[slot], def.magSize);
      assert.equal(p.reserve[slot], def.spareMags - pack - 1);
    }
  }
  assert.equal(p.reloading, false);
  assert.equal(p.mag[slot], 0);
  assert.equal(launches().length, 30, 'six cells per pack, four spares, no chambered bonus');
  p.infiniteMagazines = true;
  act(false);
  act(false, { reload: true, reloadId: 6 });
  act(false, {}, def.reloadTime);
  assert.equal(p.mag[slot], def.magSize, 'Gun Game reloads the pack');
  assert.equal(p.reserve[slot], 0);
}

console.log('QUARRY ammo passed. Single debit, cancellations, last cell, room cap and pack changes verified.');
