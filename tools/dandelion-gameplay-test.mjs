import assert from 'node:assert/strict';
import { WEAPONS } from '../shared/combatmath.js';
import { SEED_RULES, seedLaunch, stepSeed, seedAimPitch } from '../shared/seed-rules.js';
import { PlayerEntity } from '../server/sim/player.js';
import { ProjectileSystem } from '../server/sim/projectiles.js';

// SP-9 DANDELION: a lobbed carrier pod banks harmlessly while unarmed, then
// bursts on armed contact (or at its fuse) into seedlets. The carrier itself
// never blasts. Seat 14 keeps the durable id 'mgl'; everything else is seed.
const def = WEAPONS.mgl;
assert.equal(def.name, 'SP-9 DANDELION');
assert.equal(def.id, 'mgl', 'wire/durable weapon id stays mgl at slot 14');
assert.equal(def.rpm, 130);
assert.equal(def.magSize, 4);
assert.equal(def.spareMags, 3);
assert.ok(!def.chamber, 'no chambered round: visible pods equal the magazine count');
assert.equal(def.weightKg, 6.4);
assert.equal(def.sfx, 'seed');
assert.equal(def.projectile, 'seed');

assert.equal(SEED_RULES.speed, 34);
assert.equal(SEED_RULES.gravity, 9);
assert.equal(SEED_RULES.radius, 0.13);
assert.equal(SEED_RULES.fuseMs, 1400);
assert.equal(SEED_RULES.armMs, 150);
assert.equal(SEED_RULES.preArmBounces, 2);
assert.equal(SEED_RULES.bounce, 0.55);
assert.equal(SEED_RULES.seedletCount, 5);
assert.equal(SEED_RULES.seedletDamage, 55);
assert.equal(SEED_RULES.seedletRadius, 3.1);
assert.equal(SEED_RULES.seedletFuseMs, 480);
assert.equal(SEED_RULES.seedletStaggerMs, 45);
assert.equal(SEED_RULES.seedletArmMs, 120);
assert.equal(SEED_RULES.seedletSpreadSpeed, 3.2);
assert.equal(SEED_RULES.seedletCarrierFactor, 0.18);
assert.equal(SEED_RULES.knockbackRadius, 3.1);
assert.equal(SEED_RULES.burstDamage, 38);
assert.equal(SEED_RULES.burstRadius, 2.1);
assert.equal(SEED_RULES.seedletTerrainRadius, 1.6);
assert.equal(SEED_RULES.seedletTerrainPower, 150);
assert.equal(SEED_RULES.seedletMaxBlocks, 10);

// --- Shared launch shape -------------------------------------------------
{
  const pod = seedLaunch({ x: 0, y: 10, z: 0, dir: { x: 0, y: 0, z: -1 } });
  assert.equal(pod.type, 'seed');
  assert.equal(pod.bouncesLeft, SEED_RULES.preArmBounces);
  assert.equal(pod.armed, false, 'a fresh pod starts unarmed');
  assert.ok(Math.abs(Math.hypot(pod.vx, pod.vy, pod.vz) - SEED_RULES.speed) < 1e-9);
  assert.ok(Math.abs(pod.z + SEED_RULES.muzzleForward) < 1e-9, 'pod spawns ahead of the eye');
  assert.ok(Math.abs(pod.y - (10 - SEED_RULES.muzzleDrop)) < 1e-9, 'pod spawns dropped below the eye line');
}

// --- Shared integrator: gravity, pre-arm bank, spent budget, armed hit ---
const wallZ = -1;
const wall = (_x, _y, z, _dx, _dy, dz, max) => {
  if (dz >= 0) return null;
  const t = (wallZ - z) / dz;
  return t >= 0 && t <= max
    ? { t, x: 0, y: 10, z: wallZ, nx: 0, ny: 0, nz: 1 } : null;
};
{
  const pod = seedLaunch({ x: 0, y: 10, z: 0, dir: { x: 0, y: 0, z: -1 } });
  for (let i = 0; i < 5 && !pod.bounced; i++) stepSeed(pod, 0.05, wall);
  assert.equal(pod.bounced, true, 'unarmed contact banks off the wall');
  assert.equal(pod.hitSolid, false, 'an unarmed bank never bursts the carrier');
  assert.equal(pod.bouncesLeft, SEED_RULES.preArmBounces - 1);
  assert.ok(Math.abs(pod.vz - SEED_RULES.speed * SEED_RULES.bounce * SEED_RULES.wallDamping) < 1e-8,
    'a head-on bank retains restitution times wall damping');

  // Budget spent, still unarmed: the pod settles harmlessly instead of bursting.
  const spent = seedLaunch({ x: 0, y: 10, z: 0, dir: { x: 0, y: 0, z: -1 } });
  spent.bouncesLeft = 0;
  for (let i = 0; i < 5 && !spent.bounced; i++) stepSeed(spent, 0.05, wall);
  assert.equal(spent.bounced, true);
  assert.equal(spent.hitSolid, false, 'spent pre-arm budget still does not burst an unarmed pod');
  assert.equal(spent.bouncesLeft, 0);
  assert.ok(spent.vz > 0, 'the spent pod still reflects off the face');

  // Armed contact is the burst trigger.
  const armed = seedLaunch({ x: 0, y: 10, z: 0, dir: { x: 0, y: 0, z: -1 } });
  armed.armed = true;
  for (let i = 0; i < 5 && !armed.hitSolid; i++) stepSeed(armed, 0.05, wall);
  assert.equal(armed.hitSolid, true, 'armed contact sets hitSolid');
  assert.deepEqual([armed.vx, armed.vy, armed.vz], [0, 0, 0]);

  // Free flight follows gravity.
  const free = seedLaunch({ x: 0, y: 10, z: 0, dir: { x: 0, y: 1, z: -1 } });
  const vy0 = free.vy;
  stepSeed(free, 0.05, () => null);
  assert.ok(Math.abs(free.vy - (vy0 - SEED_RULES.gravity * 0.05)) < 1e-8, 'gravity integrates');
}

// --- Bot aim helper -------------------------------------------------------
{
  const pitch = seedAimPitch(20, 0);
  assert.ok(Number.isFinite(pitch) && pitch > 0 && pitch < 0.7, `low-arc pitch for 20 m: ${pitch}`);
  assert.ok(seedAimPitch(30, 0) > seedAimPitch(10, 0), 'pitch grows with distance on the low arc');
  assert.ok(Math.abs(seedAimPitch(20, 2) - seedAimPitch(20, 2)) < 1e-12);
  assert.equal(seedAimPitch(200, 0), null, 'beyond the lobbed range there is no solution');

  // Flying the closed-form pitch lands on the target height.
  const eyeY = 11.62;
  const pod = seedLaunch({
    x: 0, y: eyeY, z: 0,
    dir: { x: 0, y: Math.sin(pitch), z: -Math.cos(pitch) },
  });
  pod.armed = true;
  let heightAtTarget = null;
  for (let i = 0; i < 600 && heightAtTarget === null; i++) {
    const from = { y: pod.y, z: pod.z };
    stepSeed(pod, 1 / 60, () => null);
    if (pod.z <= -20) {
      const fraction = (-20 - from.z) / (pod.z - from.z);
      heightAtTarget = from.y + fraction * (pod.y - from.y);
    }
  }
  assert.ok(Math.abs(heightAtTarget - (eyeY - SEED_RULES.muzzleDrop)) < 0.8,
    `closed-form pitch puts the pod on the target line (got ${heightAtTarget})`);
}

// --- Server authority -----------------------------------------------------
function fixture(withTarget = true) {
  const owner = new PlayerEntity('owner', 'Owner', { x: 20, y: 10, z: 20 });
  const target = new PlayerEntity('target', 'Target', { x: 20, y: 10, z: 10 });
  const entities = new Map([[owner.id, owner], ...(withTarget ? [[target.id, target]] : [])]);
  const events = [];
  const system = new ProjectileSystem();
  const ctx = {
    now: 1000, entities, targets: entities, solidAt: () => false, getBlock: () => 0,
    canDamage: () => true, canThrow: () => false, killPlayer: () => {},
    pushEvent: (event) => events.push(event),
  };
  return { owner, target, events, system, ctx };
}

const launchSeed = (system, owner, ctx, dir) => {
  assert.equal(typeof system.launchSeed, 'function', 'ProjectileSystem exposes the seed launch');
  return system.launchSeed(owner, ctx, dir);
};
const childrenOf = (system, parentId) => [...system.active.values()]
  .filter((p) => p.type === 'seed' && (p.child === true || p.salvo === `seed:${parentId}`));
const seedletRules = (child, carrier) => child?.blastRules || carrier?.seedletBlastRules || null;

// Step until the carrier leaves the active set; report the tick it burst.
function stepUntilCarrierGone(system, ctx, carrier, maxTicks = 600) {
  for (let i = 0; i < maxTicks && system.active.has(carrier.id); i++) {
    ctx.now += 1000 / 60;
    system.step(1 / 60, ctx);
  }
  return !system.active.has(carrier.id);
}

{
  // Armed body contact: the carrier bursts and lands its contact payload
  // immediately, then the seedlets do the rest.
  const { owner, target, events, system, ctx } = fixture();
  const carrier = launchSeed(system, owner, ctx, { x: 0, y: 0, z: -1 });
  const launch = events.find((event) => event.kind === 'projectileLaunch');
  assert.equal(launch.type, 'seed', 'the client receives a seed launch');
  assert.equal(launch.fuse, SEED_RULES.fuseMs, 'the client receives the authoritative fuse');
  assert.equal(launch.arm, SEED_RULES.armMs);
  assert.ok(Math.abs(Math.hypot(...launch.v) - SEED_RULES.speed) < 1e-6,
    'the client receives the authoritative muzzle speed');

  assert.equal(stepUntilCarrierGone(system, ctx, carrier), true, 'the carrier bursts on the target');
  const payloadTaken = 100 - target.hp;
  assert.ok(payloadTaken > 0
    && payloadTaken <= SEED_RULES.burstDamage * 0.8 + 1e-6
    && payloadTaken >= SEED_RULES.burstDamage * 0.4,
  `the armed-contact burst payload lands at the burst tick, before any seedlet (took ${payloadTaken})`);
  assert.equal(owner.hp, 100, 'a forward burst does not hurt its owner');
  const children = childrenOf(system, carrier.id);
  for (let i = 1; i < children.length; i++) {
    assert.equal(children[i].explodeAt - children[i - 1].explodeAt, SEED_RULES.seedletStaggerMs,
      'seedlet fuses step by exactly the stagger');
  }
  assert.equal(children.length, SEED_RULES.seedletCount, 'the burst spawns the seedlet ring');
  for (const child of children) {
    assert.equal(child.type, 'seed');
    assert.equal(child.child, true, 'seedlets are marked children');
    assert.equal(child.salvo, `seed:${carrier.id}`, 'seedlets share the parent salvo');
    assert.ok(Math.abs((child.explodeAt - ctx.now) - SEED_RULES.seedletFuseMs)
      <= SEED_RULES.seedletStaggerMs * SEED_RULES.seedletCount,
      'seedlet fuses stagger from the burst');
    const rules = seedletRules(child, carrier);
    assert.equal(rules.damage, SEED_RULES.seedletDamage, 'each seedlet carries the seedlet blast');
    assert.equal(rules.damageRadius, SEED_RULES.seedletRadius);
  }
  const childLaunches = events.filter((event) => event.kind === 'projectileLaunch' && event.child === true);
  assert.equal(childLaunches.length, SEED_RULES.seedletCount, 'each seedlet launch is published');
  const burstEvents = events.filter((event) => event.kind === 'projectileExplode' && event.type === 'seed');
  assert.equal(burstEvents.length, 1, 'the burst itself is one pop');
  assert.equal(burstEvents[0].burst, 1, 'the carrier burst event is flagged as a burst, not a blast');

  // Seedlets arm, then explode on contact/fuse. In open sky they fuse out
  // around the burst point; their blast numbers are pinned by the rules
  // above (and by the destruction/balance suites), not by this fixture.
  for (let i = 0; i < 240 && system.active.size; i++) {
    ctx.now += 1000 / 60;
    system.step(1 / 60, ctx);
  }
  assert.equal(system.active.size, 0, 'every seedlet resolves');
  const seedletBooms = events.filter((event) => event.kind === 'projectileExplode'
    && event.type === 'seed' && !event.burst);
  assert.equal(seedletBooms.length, SEED_RULES.seedletCount, 'each seedlet explodes exactly once');
  assert.equal(owner.hp, 100, 'the forward seedlet fan never reaches back to its owner');
}

{
  // Pre-arm bank through the authority: a close wall bounces the pod harmlessly
  // and the reflected velocity/budget are published.
  const { owner, events, system, ctx } = fixture(false);
  ctx.solidAt = (_x, _y, z) => z <= 17;
  ctx.getBlock = (_x, _y, z) => z <= 17 ? 1 : 0;
  const carrier = launchSeed(system, owner, ctx, { x: 0, y: 0, z: -1 });
  for (let i = 0; i < 40 && carrier.bouncesLeft === SEED_RULES.preArmBounces; i++) {
    ctx.now += 1000 / 60;
    system.step(1 / 60, ctx);
  }
  assert.equal(carrier.bouncesLeft, SEED_RULES.preArmBounces - 1);
  assert.ok(system.active.has(carrier.id), 'the unarmed bank does not burst the pod');
  assert.ok(carrier.vz > 0, 'authority reflects from the voxel face');
  assert.ok(events.some((event) => event.kind === 'projectileUpdate'
    && event.bn === carrier.bouncesLeft && event.v[2] > 0),
  'the authority publishes the reflected velocity and bounce count');
}

{
  // Fuse expiry bursts the carrier in mid-air with NO payload: even centred
  // on a body at the burst tick, a fuse burst deals nothing by itself.
  const { owner, target, events, system, ctx } = fixture();
  const carrier = launchSeed(system, owner, ctx, { x: 1, y: 0.4, z: 0 });
  Object.assign(carrier, { x: owner.x + 8, y: owner.y + 4, z: owner.z, vx: 0, vy: 6, vz: 0 });
  ctx.now = carrier.explodeAt - 1;
  system.step(1 / 60, ctx);
  assert.ok(system.active.has(carrier.id), 'the pod does not burst before its fuse');
  // Centre the pod on the target only for the fuse tick itself, so the fuse
  // branch (checked before integration) is what bursts it, not a contact.
  Object.assign(carrier, { x: target.x, y: target.y + 1.05, z: target.z, vx: 0, vy: 6, vz: 0 });
  ctx.now = carrier.explodeAt;
  system.step(1 / 60, ctx);
  assert.ok(!system.active.has(carrier.id), 'the server bursts the pod at the configured fuse');
  assert.equal(childrenOf(system, carrier.id).length, SEED_RULES.seedletCount);
  assert.equal(target.hp, 100, 'a fuse burst deals no payload, even centred on a body');
  assert.equal(owner.hp, 100, 'a fuse burst away from the owner deals no damage');
  assert.ok(events.some((event) => event.kind === 'projectileLaunch' && event.child === true),
    'the fuse burst publishes its seedlet launches');
}

{
  // Owner contact grace: arming alone does not burst on the owner; after the
  // grace window an armed owner contact bursts the carrier.
  const { owner, system, ctx } = fixture(false);
  const carrier = launchSeed(system, owner, ctx, { x: 0, y: 0, z: -1 });
  Object.assign(carrier, { x: owner.x, y: owner.y + 1.05, z: owner.z, vx: 0, vy: 0, vz: 0 });
  ctx.now = carrier.armedAt;
  system.step(1 / 60, ctx);
  assert.ok(system.active.has(carrier.id), 'arming alone does not burst during owner grace');
  ctx.now = carrier.launchedAt + 220;
  system.step(1 / 60, ctx);
  assert.ok(!system.active.has(carrier.id), 'owner contact bursts after grace');
  assert.equal(childrenOf(system, carrier.id).length, SEED_RULES.seedletCount,
    'the owner-contact burst still spawns the seedlet ring');
  assert.ok(owner.hp < 100, 'the armed owner contact also lands the burst payload (self-damage scaled)');
}

{
  // Chaos ladder: L1 scatters one extra seedlet; L2 widens the seedlet blast.
  for (const level of [1, 2]) {
    const { owner, system, ctx } = fixture(false);
    owner.chaosUpgrades = { mgl: level };
    const carrier = launchSeed(system, owner, ctx, { x: 1, y: 0.4, z: 0 });
    Object.assign(carrier, { x: owner.x + 8, y: owner.y + 4, z: owner.z, vx: 0, vy: 6, vz: 0 });
    ctx.now = carrier.explodeAt;
    system.step(1 / 60, ctx);
    const children = childrenOf(system, carrier.id);
    assert.equal(children.length, SEED_RULES.seedletCount + 1,
      `chaos L${level} bursts one extra seedlet`);
    if (level === 2) {
      const rules = seedletRules(children[0], carrier);
      assert.ok(rules, 'seedlets carry blast rules for the chaos override');
      assert.ok(Math.abs(rules.damage - SEED_RULES.seedletDamage * 1.15) < 1e-9,
        `wide burst damage ${rules.damage}`);
      assert.ok(Math.abs(rules.damageRadius - (SEED_RULES.seedletRadius + 0.3)) < 1e-9,
        `wide burst radius ${rules.damageRadius}`);
    }
  }
}

console.log('DANDELION gameplay: launch shape, gravity, pre-arm bank budget, armed burst, seedlet ring + salvo, server burst/fuse/grace, chaos L1/L2, and bot aim pitch passed.');
