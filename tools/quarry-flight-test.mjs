import assert from 'node:assert/strict';
import { PlayerEntity } from '../server/sim/player.js';
import { MAX_ACTIVE_PROJECTILES, ProjectileSystem } from '../server/sim/projectiles.js';
import { combatDamage } from '../shared/combat-balance.js';
import { WEAPONS } from '../shared/combatmath.js';
import { quarryLaunch, quarryProfile, stepQuarry, sweepQuarryWall } from '../shared/quarry-rules.js';
import { EXPOSED_CREW_DAMAGE, infantryDamageClass } from '../shared/vehicle-armor.js';
import { AIR, BEDROCK, DIRT, GLASS, METAL, STONE, WOOD } from '../shared/world/blocks.js';
import { GroundField } from '../shared/world/ground-field.js';
import { shapeFromBoxes } from '../shared/world/voxel-shapes.js';

const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-8, `${a} vs ${b}`);
const spawn = { x: 40.5, y: 20, z: 50.5 };
const forward = { x: 0, y: 0, z: -1 };
function scene(getBlock = () => AIR) {
  const events = [], hits = [], kills = [];
  const entities = new Map(), system = new ProjectileSystem();
  function add(id, distance = 6, extra = {}) {
    const player = new PlayerEntity(id, id, { ...spawn, y: 20.43, z: spawn.z - distance });
    Object.assign(player, { yaw: 0, pitch: 0 }, extra);
    entities.set(id, player);
    return player;
  }
  const owner = add('owner', 0, spawn);
  const ctx = {
    entities, now: 1000, getBlock, solidAt: (x, y, z) => getBlock(x, y, z) !== AIR,
    canAffectWorld: () => true, canDamage: (attacker, victim) => victim.team !== 'ally',
    pushEvent: e => events.push(e), damageBlock: (...args) => hits.push(args),
    killPlayer(victim, killer, weapon, hs) {
      victim.state = 'dead';
      kills.push({ id: victim.id, by: killer.id, weapon, hs });
    },
  };
  function tick(dt = 1 / 60) { ctx.now += dt * 1000; system.step(dt, ctx); }
  function finish(p, dt) {
    for (let i = 0; i < 300 && system.active.has(p.id); i++) tick(dt);
    assert.ok(!system.active.has(p.id), 'the shot terminates');
    const end = events.filter(e => e.kind === 'projectileExplode' && e.pid === p.id);
    assert.equal(end.length, 1, 'one terminal event per launch');
    assert.equal(end[0].radius, 0);
    assert.equal(end[0].type, 'quarry');
    assert.equal(end[0].block, p.block);
    assert.equal(end[0].chaos, p.chaos);
    return end[0];
  }
  return { system, ctx, owner, add, events, hits, kills, tick, finish,
    fire: (block, dir = forward) => system.launchQuarry(owner, ctx, dir, block) };
}

// First swept contact only, regardless of iteration order, tick size or the
// grenade-damage switch in Gun Game. A pressure ring works without a core.
for (const block of [AIR, GLASS, WOOD, STONE, DIRT, METAL]) {
  const f = scene();
  f.ctx.grenadeDamage = false;
  const far = f.add('far', 7), side = f.add('side', 6, { x: spawn.x + 1 }), near = f.add('near');
  const p = f.fire(block), rules = quarryProfile(block);
  const launch = f.events[0];
  assert.equal(launch.kind, 'projectileLaunch');
  assert.equal(launch.block, block);
  assert.equal(launch.fuse, rules.lifetimeMs);
  assert.deepEqual(launch.o, [f.owner.eyeX, f.owner.eyeY, f.owner.eyeZ]);
  close(launch.v[2], -rules.speed);
  const end = f.finish(p, 0.05);
  assert.ok(!end.expired);
  close(near.hp, 100 - combatDamage(rules.damage));
  assert.ok(near.vz < 0 && near.vy > 0);
  assert.equal(near.impulseSeq, 1);
  assert.equal(near.grounded, false);
  assert.equal(f.owner.hp, 100);
  assert.equal(side.hp, 100);
  assert.equal(far.hp, 100);
  assert.equal(f.events.filter(e => e.kind === 'hit' && e.w === 'quarry').length, 1);
  assert.equal(f.system.explode(p, f.ctx), false, 'a retired core cannot hurt anyone twice');
}

// Only a centreline contact by a held core can earn the head multiplier.
for (const [block, x, hs] of [[STONE, 0, true], [STONE, 0.29, false], [AIR, 0, false]]) {
  const f = scene(), target = f.add('target', 3, { y: spawn.y, x: spawn.x + x });
  f.finish(f.fire(block));
  assert.equal(f.events.find(e => e.kind === 'hit').hs, hs);
  close(target.hp, Math.max(0, 100 - combatDamage(quarryProfile(block).damage * (hs ? WEAPONS.quarry.headMult : 1))));
  assert.deepEqual(f.kills, hs ? [{ id: 'target', by: 'owner', weapon: 'quarry', hs: true }] : []);
}

// Owner immunity lasts for the whole flight, even if a movement ability
// carries the shooter through the ring after the normal grace interval.
{
  const f = scene(), p = f.fire(AIR);
  for (let i = 0; i < 6; i++) f.tick(0.05);
  f.owner.z = p.z - 1.5;
  const target = f.add('other', spawn.z - p.z + 4);
  f.finish(p);
  assert.equal(f.owner.hp, 100);
  assert.equal(f.owner.impulseSeq, 0);
  assert.ok(target.hp < 100);
}

// A close wall stops a pressure ring even when a single frame would carry
// it well past the obstruction. The far side never receives splash damage.
for (const type of [WOOD, BEDROCK]) {
  const f = scene((x, y, z) => z === 49 ? type : AIR);
  const target = f.add('shielded', 2);
  const end = f.finish(f.fire(AIR), 0.05);
  assert.equal(end.z, 50);
  assert.deepEqual(end.n, [0, 0, 1]);
  assert.equal(f.hits.length, type === BEDROCK ? 0 : 1);
  if (f.hits.length) {
    assert.deepEqual(f.hits[0].slice(0, 6), [40, 21, 49, WOOD, quarryProfile(AIR).blockDamage, 'owner']);
    assert.equal(f.hits[0][6].mat, WOOD);
  }
  assert.equal(target.hp, 100);
  assert.equal(target.impulseSeq, 0);
}

// Only direct, solid impacts can tick a Conquest bridge or depot support.
// Both kinds still chip the struck voxel.
for (const block of [AIR, STONE]) {
  const f = scene((x, y, z) => z === 48 ? METAL : AIR);
  const structural = [];
  f.ctx.onBlast = (point, hit) => structural.push({ point, hit });
  const end = f.finish(f.fire(block));
  assert.equal(f.hits.length, 1);
  close(end.z, 49);
  assert.equal(structural.length, block === AIR ? 0 : 1);
  if (block) {
    assert.deepEqual(structural[0].hit, { key: 'quarry', ownerId: 'owner', radius: 0 });
    assert.deepEqual(structural[0].point, [40.5, 21.5, 48.5]);
  }
}

// A 1/8-cell pane just beside the centreline catches the edge of a core.
// Move the pane out of reach and the same shot clears the aperture.
for (const offset of [2, 0]) {
  const f = scene((x, y, z) => x === 40 && y === 21 && z === 48 ? WOOD : AIR);
  const frame = shapeFromBoxes([[offset, 0, 3, offset + 1, 8, 4, GLASS]], 8);
  f.ctx.solidAt.shapeAt = () => frame;
  const target = f.add('behind');
  const end = f.finish(f.fire(STONE), 0.05);
  if (offset === 2) {
    assert.equal(target.hp, 100);
    assert.equal(end.z, 48.5);
    assert.equal(f.hits.length, 1);
    assert.equal(f.hits[0][4], quarryProfile(STONE).blockDamage);
    assert.equal(f.hits[0][6].mat, GLASS);
    assert.equal(f.hits[0][6].sub[0], offset);
  } else {
    assert.ok(target.hp < 100);
    assert.equal(f.hits.length, 0);
  }
}

// A single diagonal sub-voxel, missed by the centre line and all six axes.
// The larger radius must touch at the analytic corner time. A slimmer core clears.
{
  const pane = shapeFromBoxes([[5, 5, 3, 6, 6, 4, GLASS]], 8);
  const solid = (x, y, z) => x === 0 && y === 0 && z === 0;
  solid.shapeAt = () => pane;
  const contact = r => sweepQuarryWall(solid, [0.5, 0.5, 6], [0, 0, -1], 6, r);
  const wall = contact(0.18);
  assert.deepEqual(wall.point, [0.625, 0.625, 0.5]);
  assert.deepEqual(wall.hit.sub, [5, 5, 3]);
  close(wall.t, 5.5 - Math.sqrt(0.18 ** 2 - 2 * 0.125 ** 2));
  close(Math.hypot(wall.hit.nx, wall.hit.ny, wall.hit.nz), 1);
  assert.equal(contact(0.17), null);
}

// Conquest smooth ground rises above the supporting block. Keep surface
// particles at the raised height and attribute terrain wear to the actual cell.
{
  const solid = (x, y, z) => x === 0 && y === 1 && z === 0;
  const field = new GroundField({ sx: 1, sz: 1, width: 2, smooth: [1], top: [1], H: [640, 640, 640, 640] },
    (x, y, z) => solid(x, y, z) ? STONE : AIR);
  solid.groundField = () => field;
  const wall = sweepQuarryWall(solid, [0.5, 4, 0.5], [0, -1, 0], 4, 0.18);
  assert.ok(wall.hit.ground);
  assert.equal(wall.hit.y, 1);
  close(wall.point[1], 2.5);
  close(wall.t, 1.5 - 0.18);
}

// No impulse through friend, spawn or mode protection, or on an absorbed
// hit. A seated occupant can be struck only in an exposed seat.
for (const fields of [{ team: 'ally' }, { spawnProtectedUntil: 6000 }, { beforeDamage: () => 0 }, { vehicleId: 'sealed' }]) {
  const f = scene(), target = f.add('protected', 4, fields);
  f.finish(f.fire(STONE));
  assert.equal(target.hp, 100);
  assert.equal(target.impulseSeq, 0);
  assert.equal(f.events.some(e => e.kind === 'hit'), false);
}
for (const variant of ['closed', 'wreck', 'open', 'partition']) {
  const f = scene((x, y, z) => variant === 'partition' && z === 47 ? WOOD : AIR);
  const panel = shapeFromBoxes([[0, 0, 4, 8, 8, 5, WOOD]], 8);
  f.ctx.solidAt.shapeAt = () => panel;
  const hullHits = [];
  const target = f.add('seat', 4, { y: 21, vehicleId: 'v', vehicleSeatExposed: true });
  f.ctx.vehicles = {
    projectileHit(start, dir, limit) {
      const t = (48 - start[2]) / dir[2];
      if (t < 0 || t > limit) return null;
      return { id: 'v', distance: t, normal: [0, 0, 1], point: [start[0], start[1] + t * dir[1], 48],
        wreck: variant === 'wreck', open: variant === 'open' || variant === 'partition', exit: t + 3 };
    },
    damage: (...args) => hullHits.push(args),
  };
  const p = f.fire(METAL), end = f.finish(p);
  assert.equal(target.impulseSeq, 0);
  if (variant === 'open') {
    close(target.hp, 100 - combatDamage(quarryProfile(METAL).damage * EXPOSED_CREW_DAMAGE));
    const flown = (f.ctx.now - p.launchedAt) * quarryProfile(METAL).speed / 1000;
    assert.ok(spawn.z - p.z <= flown + 1e-8, 'no instant travel into a seat beyond the current tick');
  } else {
    assert.equal(target.hp, 100);
    assert.deepEqual(end.n, [0, 0, 1]);
  }
  assert.equal(hullHits.length, variant === 'closed' || variant === 'partition' ? 1 : 0);
  if (hullHits.length) {
    const [id, damage, by, options] = hullHits[0];
    assert.equal(id, 'v');
    assert.equal(by, f.owner);
    assert.equal(options.weapon, 'quarry');
    assert.equal(options.cls, infantryDamageClass(WEAPONS.quarry));
    assert.equal(damage, quarryProfile(METAL).hullDamage);
  }
}

// Chaos is latched at launch. Server and client integrate the same arc
// for a large tick or several smaller ticks. Nearby blasts cannot detonate it.
{
  const f = scene(), dir = [0, 0.32, -1];
  f.owner.chaosUpgrades = { quarry: 3 };
  const p = f.fire(METAL, dir);
  f.owner.chaosUpgrades.quarry = 0;
  assert.equal(p.chaos, 3);
  assert.equal(f.events[0].chaos, 3);
  close(Math.hypot(p.vx, p.vy, p.vz), quarryProfile(METAL, 3).speed);
  f.system._chainDetonate({ type: 'frag' }, [p.x, p.y, p.z], { damageRadius: 5 }, f.ctx);
  assert.equal(p.chained, undefined);
  const client = quarryLaunch({ x: p.x, y: p.y, z: p.z, dir, block: METAL, chaos: 3 });
  stepQuarry(client, 0.4);
  for (let i = 0; i < 8; i++) f.tick(0.05);
  for (const key of ['x', 'y', 'z', 'vx', 'vy', 'vz']) close(p[key], client[key]);
  assert.equal(f.events.length, 1, 'no periodic steering messages');
  f.ctx.canAffectWorld = () => false;
  assert.equal(f.finish(p).expired, true);
}

// Expire on the first frame reaching the deadline, with exactly the same
// final arc at integer and fractional tick periods, even across a partial tick.
for (const block of [AIR, GLASS, WOOD, STONE, DIRT, METAL]) {
  for (const hz of [20, 25, 60, 120]) {
    const f = scene();
    f.ctx.dimensions = { sx: 512, sy: 200, sz: 512 };
    Object.assign(f.owner, { y: 100, z: 200 });
    const p = f.fire(block);
    const expected = quarryLaunch({ x: p.x, y: p.y, z: p.z, dir: forward, block });
    stepQuarry(expected, expected.lifetimeMs / 1000);
    const deadline = f.ctx.now + Math.ceil(expected.lifetimeMs * hz / 1000) * 1000 / hz;
    assert.equal(f.finish(p, 1 / hz).expired, true);
    close(f.ctx.now, deadline);
    close(p.z, expected.z);
    close(p.y, expected.y);
    assert.equal(f.hits.length, 0);
  }
}
// On a partial final tick, stop at cover just inside reach without
// reaching a voxel one centimetre past the foremost point of the ring.
for (const offset of [-0.01, 0.01]) {
  const f = scene((x, y, z) => z === 14 ? WOOD : AIR);
  const rules = quarryProfile(AIR);
  f.owner.z = 15 + rules.speed * rules.lifetimeMs / 1000 + rules.radius + offset;
  const end = f.finish(f.fire(AIR), 0.04);
  assert.equal(!!end.expired, offset > 0);
  assert.equal(f.hits.length, offset > 0 ? 0 : 1);
}
{
  const f = scene();
  assert.equal(f.fire(BEDROCK), null);
  assert.equal(f.fire(WOOD, [0, 0, 0]), null);
  assert.equal(f.fire(WOOD, { x: NaN, y: 0, z: 1 }), null);
  assert.equal(f.events.length, 0);
  for (let i = 0; i < MAX_ACTIVE_PROJECTILES; i++) assert.ok(f.fire(WOOD));
  assert.equal(f.fire(WOOD), null);
  assert.equal(f.events.length, MAX_ACTIVE_PROJECTILES);
  f.system.clear();
  assert.equal(f.system.active.size, 0);
}
console.log('QUARRY flight, contact order, material effects, hulls, protection, expiry and room cap passed.');
