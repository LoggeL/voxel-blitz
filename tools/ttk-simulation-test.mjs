import assert from 'node:assert/strict';
import { simulateFight, summarize } from './lib/ttk-simulation.mjs';
import { SEED_RULES } from '../shared/seed-rules.js';

const close = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-8, `${actual} != ${expected}`);
const rifle = simulateFight({ weapon: 'rifle', distance: 10, trace: true });
assert.equal(rifle.shots, 5);
assert.equal(rifle.killMs, 350);
assert.equal(rifle.firstAttackDamage, 20);
assert.equal(rifle.damageWindowMs, 350);
const armored = simulateFight({ weapon: 'rifle', distance: 10, armor: 100 });
assert.equal(armored.hits, 10);
assert.equal(armored.totalDamage, 200);

// Read actual HP damage, not the rounded integer displayed on the wire.
close(simulateFight({ weapon: 'smg', distance: 10 }).firstAttackDamage, 15.2);
close(simulateFight({ weapon: 'shotgun', distance: 2 }).firstAttackDamage, 104.4);
assert.equal(simulateFight({ weapon: 'sniper', distance: 120, scenario: 'ideal-head' }).killMs, 0);

const rocket = simulateFight({ weapon: 'rocket', distance: 10 });
close(rocket.firstAttackDamage, 184);
assert.equal(rocket.killMs, 216.66666666666669);
assert.equal(rocket.damageWindowMs, 0);
assert.ok(simulateFight({ weapon: 'rocket', distance: 80 }).killMs > rocket.killMs);
// DANDELION at 10–20 m (open-sky fixture, no surfaces): simulateFight drives
// the real ProjectileSystem. Measured: three connecting pods kill at both
// distances (10 m killMs 400, 20 m killMs 683). The burst payload dominates
// direct hits — firstAttackDamage is exactly burstDamage×0.8 (30.4 scaled:
// direct-victim falloff 1 at the 0.8 combat scale) — and seedlets pop
// within ~2 m of the burst point (18% carrier carry, 3.2 m/s ring spread,
// 480 ms fuse), adding the margin on the killing pod rather than the main
// damage. Three payloads plus a seedlet finish exceed 100 HP.
const mgl = simulateFight({ weapon: 'mgl', distance: 10 });
assert.ok(mgl.killMs !== null, `three connecting pods kill at 10 m (${mgl.killMs} ms)`);
assert.equal(mgl.hits, 3, `exactly three damaging bursts at 10 m (got ${mgl.hits})`);
assert.ok(mgl.firstAttackDamage >= SEED_RULES.burstDamage * 0.75
  && mgl.firstAttackDamage <= SEED_RULES.burstDamage * 0.8 + 1e-6,
  `first damage is the direct-victim payload at centre value (${mgl.firstAttackDamage})`);
const mglSalvo = simulateFight({ weapon: 'mgl', distance: 20, trace: true });
const salvoMs = mglSalvo.events.filter((event) => event.kind === 'shoot').map((event) => event.ms);
// Tick-quantised cadence: the 461.5 ms cooldown lands on 16.7 ms ticks, so
// the first interval reads 450 ms (27 ticks). The target dies before a
// third trigger pull at 20 m, so only the first interval is pinned.
assert.ok(salvoMs.length >= 2, `at least two shots leave before the kill (${salvoMs})`);
assert.ok(Math.abs((salvoMs[1] - salvoMs[0]) - 60000 / 130) <= 25,
  `first interval matches 130 rpm within a tick (${salvoMs[1] - salvoMs[0]} ms)`);
assert.equal(simulateFight({ weapon: 'mgl', distance: 56, maxSeconds: 8 }).killMs, null,
  'the DANDELION is not credited with hits beyond its reliable lower-arc reach');
assert.equal(simulateFight({ weapon: 'mgl', distance: 80, maxSeconds: 8 }).killMs, null,
  'the carrier fuse ends well short of 80 m');
const bolt = simulateFight({ weapon: 'longarc', distance: 80, scenario: 'ideal-head' });
assert.equal(bolt.headHits, 1, 'ballistic compensation must actually reach the head');
assert.equal(bolt.damageWindowMs, 0);
assert.ok(bolt.killMs > 1400, 'flight is included even in a first-impact kill');

const halfRail = simulateFight({ weapon: 'lance', distance: 10, chargeMs: 1400, maxSeconds: 1.4 });
assert.equal(halfRail.killMs, null);
assert.equal(halfRail.shots, 1);
close(halfRail.firstAttackDamage, 74.4);
assert.equal(simulateFight({ weapon: 'lance', distance: 10 }).killMs, 2816.666666666667);
const cold = simulateFight({ weapon: 'minigun', distance: 10 });
const ready = simulateFight({ weapon: 'minigun', distance: 10, minigun: 'ready' });
const hot = simulateFight({ weapon: 'minigun', distance: 10, minigun: 'hot' });
assert.ok(cold.killMs > ready.killMs && ready.killMs > hot.killMs);
assert.equal(hot.killMs, 400);
close(hot.firstAttackDamage, 12.48);
assert.equal(simulateFight({ weapon: 'knife', distance: 2, backstab: true }).killMs, 0);
assert.equal(simulateFight({ weapon: 'knife', distance: 5 }).killMs, null);
assert.equal(simulateFight({ weapon: 'flamethrower', distance: 40 }).killMs, null);
assert.ok(simulateFight({ weapon: 'flamethrower', distance: 20 }).killMs > 2000);

const caseOptions = { weapon: 'shotgun', distance: 40, scenario: 'ads-body', seed: 345 };
assert.deepEqual(simulateFight(caseOptions), simulateFight(caseOptions));
const spread = Array.from({ length: 32 }, (_, seed) => simulateFight({ ...caseOptions, seed }));
assert.ok(spread.some(f => f.killMs > simulateFight({ weapon: 'shotgun', distance: 40 }).killMs));
const reload = simulateFight({ weapon: 'shotgun', distance: 80, scenario: 'ads-body', seed: 77 });
assert.ok(reload.reloads > 0);
assert.ok(reload.shots > 7 && reload.killMs > 5000);
const censored = summarize([rifle, ...Array.from({ length: 3 }, () => ({ ...rifle, killMs: null }))]);
assert.equal(censored.medianMs, null);
assert.equal(censored.p90Ms, null);
assert.equal(censored.killRate, 0.25);
assert.throws(() => simulateFight({ weapon: 'rifle', distance: -1 }));
assert.throws(() => simulateFight({ weapon: 'rifle', distance: 10, armor: 101 }));
console.log('TTK simulation: damage precision, armor, tick cadence, spread, deterministic seeds, projectile travel, head contacts, charge, heat, reloads, range limits and censored percentiles passed.');
