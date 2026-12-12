import assert from 'node:assert/strict';
import * as B from '../shared/world/blocks.js';
import { WEAPONS, WEAPON_IDS, FREE_WEAPON_IDS } from '../shared/combatmath.js';
import { ATTACHMENT_SLOTS } from '../shared/weapon-attachments.js';
import { GUN_GAME_WEAPON_ORDER, WEAPON_PRICES } from '../shared/modes.js';
import { QUARRY_RULES, canQuarryBlock, quarryMaterial, quarryProfile, quarryLaunch, stepQuarry } from '../shared/quarry-rules.js';

const { quarry } = WEAPONS;
assert.equal(WEAPON_IDS[14], quarry.id);
assert.equal(WEAPON_IDS[15], 'stinger');
assert.equal(WEAPON_IDS[20], 'doppler');
assert.equal(WEAPON_IDS.length, 21);
assert.equal(FREE_WEAPON_IDS.length, 16);
assert.deepEqual(new Set(GUN_GAME_WEAPON_ORDER), new Set(FREE_WEAPON_IDS));
assert.deepEqual(new Set(Object.keys(WEAPON_PRICES)), new Set(FREE_WEAPON_IDS));
assert.deepEqual(new Set(Object.keys(ATTACHMENT_SLOTS)), new Set(WEAPON_IDS));
assert.equal(quarry.charge.ms, QUARRY_RULES.chargeMs);
assert.equal(quarry.charge.holdMaxMs, QUARRY_RULES.holdMaxMs);
assert.equal(quarry.damage[2], quarryProfile().speed * quarryProfile().lifetimeMs / 1000);

for (const invalid of [-1, null, NaN, 0.1, '3', 30, 255, undefined, ...B.PASSABLE_BLOCKS,
  B.BEDROCK, B.BARRICADE, B.MC_TNT]) {
  assert.equal(canQuarryBlock(invalid), false, String(invalid));
  assert.equal(quarryMaterial(invalid), 'air');
}
for (const [family, variants] of Object.entries({
  glass: [B.GLASS, B.MC_GLASS, B.ROOFLIGHT],
  wood: [B.PLANK, B.TIMBER, B.DUST_WOOD, B.WOOD, B.BIRCH_LOG, B.MC_PLANKS],
  earth: [B.SAND, B.DIRT, B.MC_DIRT, B.MEADOW, B.MUD, B.BB_SAND],
  stone: [B.CONCRETE, B.BRICK, B.STONE, B.MC_STONE, B.POOL_TILE_BLUE, B.BAILEY_TURF],
  metal: [B.METAL, B.RUST, B.CORRUGATED_STEEL, B.MC_IRON],
})) for (const id of variants) assert.equal(quarryMaterial(id), family, 'block ' + id);

// A client can join at any frame rate. A mixed series of long and short
// frames must end up at the same point as the authoritative fixed steps.
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, a + ' != ' + b);
const eye = { x: 2.5, y: 30, z: 15 };
for (const id of [B.AIR, ...Object.keys(B.BLOCK_HP).map(Number).filter(canQuarryBlock)]) {
  for (const chaos of [0, 1, 2, 3]) {
    const profile = quarryProfile(id, chaos);
    assert.ok(Object.isFrozen(profile));
    const a = quarryLaunch({ ...eye, dir: [0.3, 0.4, -0.5], block: id, chaos });
    const b = quarryLaunch({ ...eye, dir: { x: 3, y: 4, z: -5 }, block: id, chaos });
    assert.equal(a.block, id, 'preserve the actual map tile, including variants');
    near(Math.hypot(a.vx, a.vy, a.vz), profile.speed);
    const seconds = 0.5;
    const finalY = eye.y + a.vy * seconds - profile.gravity * seconds ** 2 / 2;
    for (let i = 0; i < 30; i++) stepQuarry(a, 1 / 60);
    for (const dt of [0.007, 0.016, 0.13, 0.24, 0.107]) stepQuarry(b, dt);
    near(b.y, finalY);
    for (const key of ['x', 'y', 'z', 'vx', 'vy', 'vz']) near(a[key], b[key]);
    const settled = { ...a };
    for (const dt of [NaN, Infinity, -1, 0]) stepQuarry(a, dt);
    assert.deepEqual(a, settled);
  }
}
for (const dir of [undefined, null, [0, 0, 0], [Number.MIN_VALUE, 0, 0], ['2', 0, 1], [1, Infinity, 4], { x: 0, y: 1 }]) {
  assert.equal(quarryLaunch({ ...eye, dir }), null);
}
console.log('QUARRY slots, kit compatibility, map materials and frame-independent flight passed.');
