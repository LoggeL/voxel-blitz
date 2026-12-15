// Rocket truck sight. Feed the HUD the actual launch, burst and impact events from a Conquest simulation.
import assert from 'node:assert/strict';
import { ArtilleryTracks, clusterFallSeconds, clusterImpactSeconds } from '../public/js/ui/conquest/artillery-tracks.js';
import { ProjectileSystem } from '../server/sim/projectiles.js';
import { TICK_MS } from '../server/protocol/admission.js';
import { VEHICLE_WEAPONS } from '../shared/vehicle-defs.js';

const empty = { flights: [], impacts: [] };
const cluster = VEHICLE_WEAPONS.artyCluster.cluster;
for (const weapon of ['artyRocket', 'artyCluster']) {
  const game = new ProjectileSystem(), tracks = new ArtilleryTracks();
  const clustered = weapon === 'artyCluster';
  let casts = 0, burst = false, pieces = 0;
  const floor = (from, dir, len) => {
    casts++;
    const t = (1 - from.y) / dir.y;
    return dir.y < 0 && t >= 0 && t <= len ? { t } : null;
  };
  const ctx = {
    now: 0, entities: new Map(), dimensions: { sx: 768, sy: 96, sz: 768 },
    getBlock: (x, y) => y === 0 ? 3 : 0, destroyBlock: () => false,
    pushEvent(ev) {
      tracks.handleEvent(ev, 'me', ctx.now, floor);
      const current = tracks.sample('truck', ctx.now);
      const { flights, impacts } = current;
      if (ev.kind === 'projectileLaunch' || ev.burst) {
        assert.equal(flights.length, 1, 'one countdown, including after a cluster opens');
        assert.equal(impacts.length, 0, 'a burst in the air is not a landing');
        if (ev.burst) {
          burst = true;
          assert.ok(Math.abs(flights[0].remaining - clusterFallSeconds(ev.y - 1)) < 0.01);
        }
        if (ev.kind === 'projectileLaunch' && ev.vehicleWeapon === cluster.weapon) {
          assert.equal(current.pieces.length, ++pieces);
          const point = current.pieces.at(-1);
          assert.deepEqual(point, { x: ev.o[0], z: ev.o[2] }, 'split marks use actual child events');
          const next = tracks.sample('truck', ctx.now + 250).pieces.at(-1);
          assert.equal(next.x, point.x + ev.v[0] * 0.25);
        }
      } else {
        assert.equal(flights.length, 0, 'the first landing retires the countdown');
        if (clustered) {
          assert.equal(current.landed, impacts.length, 'each landing adds exactly one impact');
          assert.equal(current.pieces?.length ?? 0, cluster.count - current.landed, 'the split count stays stable');
        }
        assert.deepEqual(impacts.find(hit => hit.pid === ev.pid), {
          pid: ev.pid, weapon: ev.vehicleWeapon, x: ev.x, z: ev.z, age: 0, small: clustered,
        }, 'only the server explosion supplies the final coordinates');
      }
    },
  };
  game.launchVehicleProjectile({ id: 'me' }, { weapon, origin: [200, 6, 550], dir: [0, 0.8, -0.6], vehicleId: 'truck' }, ctx);
  const mark = tracks.sample('truck', 0).flights[0], launchCasts = casts;
  assert.ok(casts > 0 && mark.progress === 0);
  for (let i = 0; i < 1000 && game.active.size; i++) {
    ctx.now += TICK_MS;
    game.step(TICK_MS / 1000, ctx);
  }
  const hits = tracks.sample('truck', ctx.now).impacts;
  assert.equal(hits.length, clustered ? cluster.count : 1);
  assert.equal(pieces, clustered ? cluster.count : 0);
  assert.equal(tracks.sample('truck', ctx.now).pieces, undefined, 'landed fragments leave no stale dots');
  assert.equal(burst, clustered);
  assert.ok(Math.abs(mark.remaining - ctx.now / 1000) < 0.1, 'predicted and observed landing times agree');
  assert.equal(casts, launchCasts, 'no terrain casts per frame or per child');
  assert.deepEqual(tracks.sample('truck', ctx.now + 1401), empty);
}

// Lost events, wrong owners, no world picker, several vehicles and an early impact.
const launch = { id: 'me', pid: 'a', kind: 'projectileLaunch', vehicleWeapon: 'artyRocket', vehicleId: 'one',
  o: [4, 5, 6], v: [5, 20, -8], g: 10, fuse: 16000 };
const hit = { id: 'me', pid: 'a', kind: 'projectileExplode', vehicleWeapon: 'artyRocket', x: 7, z: 8 };
const tracks = new ArtilleryTracks();
for (const invalid of [{ id: 'enemy' }, { pid: null }, { vehicleId: null }, { g: 0 }, { v: [NaN, 0, 0] }, { v: [0, 1e9, 0] },
  { o: [2] }, { vehicleWeapon: 'mortarHE' }, { fuse: -1 }, { kind: 'shoot' }]) {
  tracks.handleEvent({ ...launch, ...invalid }, 'me', 100);
}
assert.deepEqual(tracks.sample('one', 100), empty);
tracks.handleEvent(launch, 'me', 100);
tracks.handleEvent(launch, 'me', 300);
tracks.handleEvent({ ...launch, pid: 'b', v: [5, 10, 0] }, 'me', 500);
tracks.handleEvent({ ...launch, pid: 'c', vehicleId: 'two' }, 'me', 500);
for (const invalid of [{ id: 'other' }, { x: Infinity }, { pid: 'unknown' }, { vehicleWeapon: 'artyCluster' }]) {
  tracks.handleEvent({ ...hit, ...invalid }, 'me', 600);
}
const flights = tracks.sample('one', 1100).flights;
assert.deepEqual(flights.map(f => f.pid), ['b', 'a']);
assert.deepEqual(flights[1], { pid: 'a', weapon: 'artyRocket', from: { x: 4, z: 6 }, x: 24, z: -26, remaining: 3, progress: 0.25 });
assert.deepEqual(tracks.sample('two', 1100).flights.map(f => f.pid), ['c']);
tracks.handleEvent(hit, 'me', 1200);
tracks.handleEvent({ ...hit, x: 99 }, 'me', 1300);
assert.deepEqual(tracks.sample('one', 1500).impacts, [{ pid: 'a', weapon: 'artyRocket', x: 7, z: 8, age: 0.3, small: false }]);
assert.deepEqual(tracks.sample('one', 3500), empty, 'an overdue prediction fades without creating a hit');
tracks.handleEvent({ ...hit, pid: 'b' }, 'me', 18000);
assert.deepEqual(tracks.sample('one', 18000), empty, 'a stale explosion cannot revive an expired shot');
tracks.handleEvent({ ...launch, vehicleWeapon: 'artyCluster' }, 'me', 19000);
tracks.handleEvent({ ...hit, vehicleWeapon: 'artyCluster' }, 'me', 19100);
assert.equal(tracks.sample('one', 19100).impacts[0].small, false, 'a carrier that did not burst landed as one round');
assert.equal(clusterImpactSeconds(0.1, 50, 20), 0.1, 'a roof hit while still rising has no descent phase');
tracks.clear();
assert.deepEqual(tracks.sample('one', 19100), empty);
// The first pulse can expire before the next landing over uneven ground.
tracks.handleEvent({ ...launch, vehicleWeapon: 'artyCluster' }, 'me', 0);
tracks.handleEvent({ ...hit, vehicleWeapon: 'artyCluster', burst: 1, y: 5 + cluster.height }, 'me', 100);
for (const pid of ['left', 'right']) {
  tracks.handleEvent({ ...launch, vehicleWeapon: cluster.weapon, o: [7, 5 + cluster.height, 8], pid }, 'me', 100);
}
tracks.handleEvent({ ...hit, vehicleWeapon: cluster.weapon, pid: 'left' }, 'me', 200);
const falling = tracks.sample('one', 1650);
assert.equal(falling.impacts.length, 0);
assert.equal(falling.pieces.length + falling.landed, 2, 'the split stays intact when the first pulse fades');
tracks.handleEvent({ ...hit, vehicleWeapon: cluster.weapon, pid: 'right' }, 'me', 1700);
assert.equal(tracks.sample('one', 1700).landed, 2);
tracks.clear();
for (let pid = 1; pid <= 100; pid++) tracks.handleEvent({ ...launch, pid }, 'me', 20000);
assert.equal(tracks.sample('one', 20000).flights.length, 64, 'the tracker retains a bounded set');
tracks.handleEvent({ ...launch, id: 'next' }, 'next', 20100);
assert.equal(tracks.sample('one', 20100).flights.length, 1, 'a new local player starts with a clean sight');
console.log('conquest-artillery-tracks-test: passed');
