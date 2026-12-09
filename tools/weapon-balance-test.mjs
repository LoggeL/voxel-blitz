import assert from 'node:assert/strict';
import { simulateFight } from './lib/ttk-simulation.mjs';
import { simulateBlast } from './lib/blast-simulation.mjs';
import { ROCKET_RULES } from '../shared/rocket-rules.js';
import { SEED_RULES, seedLaunch, stepSeed } from '../shared/seed-rules.js';
import { runBlastImpulseContracts } from './contracts/blast-impulse-contracts.mjs';

const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-8, `${a} != ${b}`);
// Role boundaries: short-range shotgun still kills; the 10 m body shot does not.
assert.equal(simulateFight({ weapon: 'shotgun', distance: 5 }).killMs, 0);
assert.equal(simulateFight({ weapon: 'shotgun', distance: 10 }).shots, 2);
assert.equal(simulateFight({ weapon: 'revolver', distance: 10, scenario: 'ideal-head' }).shots, 2);
assert.equal(simulateFight({ weapon: 'revolver', distance: 80, scenario: 'ideal-head' }).shots, 3);
assert.equal(simulateFight({ weapon: 'revolver', distance: 80 }).shots, 5);
assert.equal(simulateFight({ weapon: 'minigun', distance: 10, minigun: 'hot' }).killMs, 400);
assert.equal(simulateFight({ weapon: 'flamethrower', distance: 10 }).killMs, 1350);
// SB-1 SUDSBLASTER: a 3-tap Soap Shot that loses every hitscan duel and cannot reach 30 m.
const bubbleClose = simulateFight({ weapon: 'bubble', distance: 5 });
assert.equal(bubbleClose.shots, 3);
assert.ok(bubbleClose.killMs >= 500 && bubbleClose.killMs <= 750, `bubble 5 m kill ${bubbleClose.killMs}`);
assert.ok(bubbleClose.killMs > simulateFight({ weapon: 'rifle', distance: 5 }).killMs
  && bubbleClose.killMs > simulateFight({ weapon: 'smg', distance: 5 }).killMs, 'bubble loses the 5 m duel');
assert.ok(simulateFight({ weapon: 'bubble', distance: 15 }).killMs <= 1600);
assert.equal(simulateFight({ weapon: 'bubble', distance: 30, maxSeconds: 4 }).killMs, null);

// Hitpoints come from the actual explosion path, including scaling and rounding.
close(simulateBlast({ direct: true }).damage, 184);
close(simulateBlast({ distance: 0 }).damage, 104);
close(simulateBlast({ distance: 3 }).damage, 57.76);
close(simulateBlast({ distance: 5 }).damage, 29.36);
assert.equal(simulateBlast({ distance: ROCKET_RULES.damageRadius }).damage, 0);
assert.equal(simulateBlast({ distance: 8 }).damage, 0);
assert.equal(simulateBlast({ distance: 3, blocked: true }).damage, 0);
assert.equal(simulateBlast({ distance: 5 }).impulse, 0, 'added damage reach must not expand pressure');
assert.equal(ROCKET_RULES.terrainRadius, 4.4);
assert.ok(simulateBlast({ distance: 2, self: true }).damage < simulateBlast({ distance: 2 }).damage);
assert.ok(simulateBlast({ distance: 2, self: true }).impulse > simulateBlast({ distance: 2 }).impulse);

// DANDELION: one seedlet at point blank is 55 raw (44 through the global
// multiplier). An armed-contact burst adds its 38-raw payload in 2.1 m on
// top, so payload + a centred seedlet peak at 93 raw (74.4 scaled) — under
// the 100 one-shot ceiling alone (payload centre alone: 38×0.8 = 30.4), but
// a burst on target needs only one more centred seedlet to finish.
// (Payload wiring — contact only, never on fuse — is pinned in
// dandelion-gameplay-test; here only its falloff arithmetic is measured.)
const SEEDLET_BLAST = Object.freeze({
  damage: SEED_RULES.seedletDamage, damageRadius: SEED_RULES.seedletRadius,
  damageFalloffExponent: SEED_RULES.damageFalloffExponent, selfDamage: SEED_RULES.selfDamage,
  knockback: SEED_RULES.knockback, selfKnockback: SEED_RULES.knockback,
  knockbackRadius: SEED_RULES.knockbackRadius, knockbackFalloff: SEED_RULES.knockbackFalloff,
  terrainRadius: SEED_RULES.seedletTerrainRadius, terrainPower: SEED_RULES.seedletTerrainPower,
  maxDestroyedBlocks: SEED_RULES.seedletMaxBlocks, directDamage: 0,
});
const seedletBlast = (opts) => simulateBlast({ type: 'seed', child: true, blastRules: SEEDLET_BLAST, ...opts });
close(seedletBlast({ direct: true }).damage, SEED_RULES.seedletDamage * 0.8);
close(seedletBlast({ distance: 0 }).damage, SEED_RULES.seedletDamage * 0.8);
assert.ok(seedletBlast({ direct: true }).hpLeft > 0, 'one seedlet cannot one-shot');
close(seedletBlast({ direct: true }).hpLeft, 100 - SEED_RULES.seedletDamage * 0.8);
assert.equal(seedletBlast({ distance: SEED_RULES.seedletRadius }).damage, 0,
  'seedlet damage ends at its radius');
const BURST_PAYLOAD = Object.freeze({ ...SEEDLET_BLAST,
  damage: SEED_RULES.burstDamage, damageRadius: SEED_RULES.burstRadius,
  knockbackRadius: SEED_RULES.burstRadius });
const payloadBlast = (opts) => simulateBlast({ type: 'seed', child: true, blastRules: BURST_PAYLOAD, ...opts });
close(payloadBlast({ distance: 0 }).damage, SEED_RULES.burstDamage * 0.8);
assert.equal(payloadBlast({ distance: SEED_RULES.burstRadius }).damage, 0,
  'burst payload ends at its radius');
close(payloadBlast({ distance: 0 }).damage + seedletBlast({ distance: 0 }).damage,
  (SEED_RULES.burstDamage + SEED_RULES.seedletDamage) * 0.8,
  'payload plus a centred seedlet peaks at 74.4 scaled');
assert.ok((SEED_RULES.burstDamage + SEED_RULES.seedletDamage) * 0.8 < 100,
  'even a point-blank burst cannot one-shot');
{
  const wallZ = -0.6;
  const wallRay = (ox, _oy, oz, _dx, _dy, dz, max) => {
    if (dz >= 0) return null;
    const t = (wallZ - oz) / dz;
    return t >= 0 && t <= max ? { t, x: 0, y: 0, z: -1, nx: 0, ny: 0, nz: 1 } : null;
  };
  const bouncing = seedLaunch({ x: 0, y: 10, z: 0, dir: { x: 0, y: 0, z: -1 } });
  stepSeed(bouncing, 0.05, wallRay);
  assert.equal(bouncing.bouncesLeft, SEED_RULES.preArmBounces - 1);
  assert.ok(bouncing.vz > 0 && bouncing.z > wallZ && bouncing.vy < 0,
    'the unarmed pod clears the wall, banks harmlessly, and follows gravity');
  const spent = seedLaunch({ x: 0, y: 10, z: 0, dir: { x: 0, y: 0, z: -1 } });
  spent.bouncesLeft = 0;
  stepSeed(spent, 0.05, wallRay);
  assert.equal(spent.hitSolid, false,
    'a spent unarmed pod still banks harmlessly instead of bursting');
  assert.equal(spent.bounced, true);
}
const armored = simulateBlast({ direct: true, armor: 100 });
close(armored.hpLeft, 16);
let previous = Infinity;
for (let distance = 0; distance <= 8; distance += 0.125) {
  const { damage } = simulateBlast({ distance });
  assert.ok(Number.isFinite(damage) && damage >= 0 && damage <= previous, 'splash decreases monotonically');
  previous = damage;
}
// Existing grenade/rocket pressure, cover, and client impulse reconciliation.
runBlastImpulseContracts((value, message) => assert.ok(value, message));
console.log('Weapon balance: near/far kill boundaries, minigun bonus, flame buff, bubble reach, DANDELION seedlet blast and bank balance, curved falloff, radius cutoff, cover, armor and preserved rocket-jump pressure passed.');
