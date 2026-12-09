import assert from 'node:assert/strict';
import { WEAPONS, WEAPON_IDS, reloadPlan } from '../shared/combatmath.js';
import { beginReload, advanceReload } from '../shared/reload.js';
import { chaosWeaponDef } from '../shared/chaos.js';
import { PlayerEntity } from '../server/sim/player.js';
import { resolveWeaponIntent } from '../server/sim/combat.js';
import { updateTimers } from '../server/sim/movement.js';

// SP-9 DANDELION: a four-pod side tube with NO chambered round. The visible
// pods are the magazine: a full reload always delivers exactly magSize pods,
// tactical or empty, and a tactical swap simply runs faster.
const mgl = WEAPONS.mgl;
assert.ok(!mgl.chamber, 'the DANDELION has no chambered round');
assert.equal(mgl.magSize, 4);
assert.equal(mgl.spareMags, 3);
assert.equal(mgl.rpm, 130);
assert.equal(mgl.sfx, 'seed');
assert.equal(mgl.projectile, 'seed');
assert.ok(mgl.tacTime < mgl.reloadTime, 'the shorter tactical stroke stays faster');

function swap(def, mag, reserve = 3) {
  const ammo = { mag, reserve };
  const plan = beginReload(def, ammo);
  const during = ammo.mag;
  advanceReload(plan, def, ammo, plan.seconds + 1);
  return { plan, during, ...ammo };
}

for (const mag of [0, 1, 2, 3]) {
  const result = swap(mgl, mag);
  assert.equal(result.during, 0, `swap from ${mag}: the tube drops at once (no chambered round kept)`);
  assert.equal(result.mag, mgl.magSize, `swap from ${mag} delivers a full tube of ${mgl.magSize} pods`);
  assert.equal(result.reserve, 2, 'one spare tube is consumed per swap');
  assert.equal(result.plan.chambered, false);
  assert.equal(result.plan.seconds, mag > 0 ? mgl.tacTime : mgl.reloadTime,
    mag > 0 ? 'partial tube swaps on the tactical stroke' : 'an empty tube takes the full reload');
  assert.equal(result.plan.rounds, mgl.magSize);
}
assert.equal(beginReload(mgl, { mag: mgl.magSize, reserve: 3 }), null, 'a full tube does not swap');
assert.equal(beginReload(mgl, { mag: 0, reserve: 0 }), null, 'no spare tube, no swap');

// Chaos L3 "Spare chamber": one additional pod per tube.
const upgraded = chaosWeaponDef({ chaosUpgrades: { mgl: 3 } }, mgl);
assert.equal(upgraded.magSize, mgl.magSize + 1);
assert.ok(!upgraded.chamber);
assert.deepEqual([swap(upgraded, 0).mag, swap(upgraded, 2).mag], [5, 5],
  'the upgraded tube fills to five however it is swapped');

// Life total: the starting tube plus three spare tubes give 4 + 3 x 4 = 16 pods.
let fired = mgl.magSize;
let ammo = { mag: 0, reserve: mgl.spareMags };
while (ammo.reserve > 0) {
  const plan = beginReload(mgl, ammo);
  advanceReload(plan, mgl, ammo, plan.seconds);
  assert.equal(ammo.mag, mgl.magSize, 'every reload tops the tube back up');
  fired += ammo.mag;
  ammo.mag = 0;
}
assert.equal(fired, 16, 'always emptying the launcher still yields sixteen pods per life');

// Other magazine weapons keep dropping the whole magazine.
for (const id of WEAPON_IDS) {
  const def = WEAPONS[id];
  if (def.reloadStages || def.mode === 'melee' || def.glaive || !(def.magSize > 1)) continue;
  const plan = reloadPlan(def, 1, 3);
  assert.equal(plan.chambered, false, `${id} has no separate chamber`);
  assert.equal(swap(def, 1).during, 0, `${id} still drops its magazine`);
  assert.equal(swap(def, 0).mag, def.magSize, `${id} empty swap still fills the magazine`);
}

// Server authority: the same rules run through the authoritative intent path.
const context = { canUseWeapon: () => true, canFire: () => true };
const slot = WEAPON_IDS.indexOf('mgl');
assert.equal(slot, 14, 'the DANDELION keeps durable slot 14');
for (const [start, expected, seconds] of [[2, 4, mgl.tacTime], [0, 4, mgl.reloadTime]]) {
  const player = new PlayerEntity(`dandelion-${start}`, 'Test', { x: 4, y: 2, z: 4 }, false);
  player.weapon = slot;
  player.deployT = 0;
  player.mag[slot] = start;
  assert.equal(player.reserve[slot], mgl.spareMags);
  player.input = { reload: true, reloadId: 1, wantFire: false };
  resolveWeaponIntent(player, 0.02, context);
  assert.equal(player.reloading, true);
  assert.equal(player.mag[slot], 0, 'the authority drops the whole tube at once: no chambered round remains');
  let elapsed = 0;
  while (player.reloading && elapsed < 6) {
    player.input = { reload: false, reloadId: 1, wantFire: false };
    updateTimers(player, 0.02);
    resolveWeaponIntent(player, 0.02, context);
    elapsed += 0.02;
  }
  assert.equal(player.mag[slot], expected, `authoritative swap from ${start} fills the tube`);
  assert.equal(player.reserve[slot], mgl.spareMags - 1);
  assert.ok(Math.abs(elapsed - seconds) < 0.05, `authoritative swap time ${elapsed} ~ ${seconds}`);
}

console.log('DANDELION ammo: no chamber, full-tube tactical/empty swaps, chaos spare pod, life total of 16, and authority passed.');
