// Hulls on the smooth ground (docs/smooth-ground.md), on both battlefields:
// every parked vehicle starts clear of the surface; jeep and tank drive hills
// up and down lying on them; every straight run a hull finishes on the block
// ground it also finishes on the smooth one; a helicopter sets down on a slope
// and lifts off again; a titan walks a hill without leaving the ground and out
// of a one-voxel pit; the artillery drives out of a Frontier ford.
import assert from 'node:assert/strict';
import { createMapState } from '../shared/worlddata.js';
import { AIR } from '../shared/world/blocks.js';
import { FRONTIER_CROSSINGS } from '../shared/world/frontier-terrain.js';
import { vehicleDef, vehicleLocalPoint } from '../shared/vehicle-defs.js';
import { stepTitanWalk, createTitanMove } from '../shared/vehicle-handling/titan.js';
import { GameEngine } from '../server/game.js';

const STEP = 1 / 120;
const HEADINGS = 8;

/** A deterministic stream in [0, 1). */
function stream(seed) {
  let state = seed >>> 0;
  return () => { state = (Math.imul(state, 1664525) + 1013904223) >>> 0; return state / 4294967296; };
}

/** Free air over every column within `half` of the straight run, all of them smooth. */
function openRun(world, field, x, z, dx, dz, length, half, headroom, beyond = 5) {
  for (let s = -5; s <= length + beyond; s += 1) {
    for (let w = -half; w <= half; w += 1) {
      const cx = Math.floor(x + dx * s - dz * w), cz = Math.floor(z + dz * s + dx * w), h = field.topY(cx, cz);
      if (h < 0) return false;
      for (let y = h + 1; y <= h + headroom; y++) if (world.getBlock(cx, y, cz) !== AIR) return false;
    }
  }
  return true;
}

/** The open runs that climb most. */
function hills(world, field, length, half, count, beyond = 5, { height = 5, maxRise = Infinity } = {}) {
  const found = [];
  for (let z = 48; z < field.sz - 48; z += 5) {
    for (let x = 48; x < field.sx - 48; x += 5) {
      for (let k = 0; k < HEADINGS; k++) {
        const yaw = k * Math.PI * 2 / HEADINGS, dx = -Math.sin(yaw), dz = -Math.cos(yaw);
        const from = field.surfaceY(x + 0.5, z + 0.5), to = field.surfaceY(x + 0.5 + dx * length, z + 0.5 + dz * length);
        if (from === null || to === null || to - from < 2 || to - from > maxRise) continue;
        found.push({ x: x + 0.5, z: z + 0.5, yaw, dx, dz, rise: to - from });
      }
    }
  }
  found.sort((a, b) => b.rise - a.rise);
  const runs = [];
  for (const run of found) {
    if (runs.some(other => Math.hypot(other.x - run.x, other.z - run.z) < 40)) continue;
    if (!openRun(world, field, run.x, run.z, run.dx, run.dz, length, half, height, beyond)) continue;
    runs.push(run);
    if (runs.length === count) break;
  }
  assert.ok(runs.length === count, `only ${runs.length} open hill runs`);
  return runs;
}

/** Height of the surface or, off smooth columns, of the first block top under (x, from, z). */
function floorUnder(world, field, x, z, from) {
  const s = field.surfaceY(x, z);
  if (s !== null) return s;
  for (let y = Math.floor(from); y > 0; y--) if (world.getBlock(Math.floor(x), y, Math.floor(z)) !== AIR) return y + 1;
  return 0;
}

/** The smallest and the per-end smallest distance of a hull's floor over the ground (negative: sunk). */
function clearance(world, field, v, halfW, zFrom, zTo) {
  let min = Infinity, front = Infinity, back = Infinity;
  for (let i = 0; i <= 8; i++) {
    for (let j = 0; j <= 16; j++) {
      const lz = zFrom + (zTo - zFrom) * j / 16;
      const p = vehicleLocalPoint(v, -halfW + 2 * halfW * i / 8, 0, lz);
      const gap = p[1] - floorUnder(world, field, p[0], p[2], p[1] + 1);
      min = Math.min(min, gap);
      if (j <= 4) front = Math.min(front, gap);
      if (j >= 12) back = Math.min(back, gap);
    }
  }
  return { min, front, back };
}

/** A fresh hull of the pad vehicle `type` set down at a pose. */
function park(system, type, x, z, yaw, y) {
  const v = [...system.vehicles.values()].find(item => item.type === type);
  assert.ok(v, `no ${type} on this map`);
  system.respawnAt(v, { x, y, z, yaw }, v.team ?? 'alpha');
  system.fallSpeeds.delete(v.id);
  Object.assign(v, { attitudeKey: null, speed: 0, yawRate: 0, leftTrackSpeed: 0, rightTrackSpeed: 0, scraping: false });
  system.restMemos.delete(v);
  return v;
}

/** One server tick of a driven ground hull: four substeps, then the attitude. */
function drive(system, v, throttle, brake = 0) {
  for (let i = 0; i < 4; i++) {
    system.contactClock += STEP;
    system.advanceGround(v, null, { throttle, steer: 0, brake }, STEP);
  }
  system.updateAttitude(v, 4 * STEP);
}

/** Drive straight for up to `seconds` until `length` metres are made; returns the distance. */
function runStraight(system, v, run, length, seconds, each = null) {
  let made = 0;
  for (let tick = 0; tick < seconds * 30 && made < length; tick++) {
    drive(system, v, Math.abs(v.speed) < 11 ? 1 : 0);
    made = (v.x - run.x) * run.dx + (v.z - run.z) * run.dz;
    each?.(tick);
  }
  return made;
}

const report = [];
for (const id of ['frontier', 'redrock', 'fjord']) {
  const world = createMapState(id);
  const engine = new GameEngine({ mode: 'conquest', world, mapMeta: world.meta });
  const system = engine.vehicles, field = world.groundField(), d = world.dimensions;
  system.ramVoxels = () => null;   // keep the map whole across runs

  // 1. Every parked hull stands: clear of the surface, held by it, aircraft on their gear.
  const pads = [...system.vehicles.values()].filter(v => v.hp > 0);
  for (const v of pads) {
    assert.ok(system.clearHull(v, v.x, v.y, v.z), `${id}: ${v.id} starts inside the ground`);
    assert.ok(system.placement(v, v.x, v.z) !== null, `${id}: ${v.id} has no stance on its pad`);
  }
  const before = new Map(pads.map(v => [v.id, [v.x, v.z, v.hp]]));
  for (let tick = 0; tick < 60; tick++) system.step(1 / 30);
  for (const v of pads) {
    const [x, z, hp] = before.get(v.id);
    assert.ok(Math.hypot(v.x - x, v.z - z) < 0.5 && v.hp === hp, `${id}: parked ${v.id} moved or lost health`);
    if (vehicleDef(v).handling === 'rotor' || vehicleDef(v).handling === 'fixedwing') assert.ok(v.grounded, `${id}: ${v.id} is not on its gear`);
  }

  // 2. Hills, up and down again (reversing), lying on the surface.
  for (const type of ['jeep', 'tank']) {
    const { halfWidth, halfLength } = vehicleDef(type).collider;
    let worstSink = 0, worstHover = 0, steepest = 0;
    // Open ground past the goal too: the hull still has to brake.
    for (const run of hills(world, field, 22, 3, 3, 16)) {
      const v = park(system, type, run.x, run.z, run.yaw, field.surfaceY(run.x, run.z));
      for (let i = 0; i < 20; i++) drive(system, v, 0);
      const hp = v.hp;
      const watch = (tick) => {
        if (tick < 3) return;
        const gap = clearance(world, field, v, halfWidth, -halfLength, halfLength).min;
        worstSink = Math.max(worstSink, -gap);
        worstHover = Math.max(worstHover, gap);
        steepest = Math.max(steepest, Math.abs(v.pitch), Math.abs(v.roll));
      };
      const made = runStraight(system, v, run, 22, 12, watch);
      assert.ok(made >= 22, `${id}: ${type} stuck climbing after ${made.toFixed(1)} m at ${v.x.toFixed(1)}, ${v.z.toFixed(1)}`);
      for (let tick = 0; tick < 40; tick++) { drive(system, v, 0, 1); watch(tick); }
      let back = 0;
      for (let tick = 0; tick < 30 * 20 && back < 18; tick++) {
        drive(system, v, Math.abs(v.speed) < 7 || v.speed > 0 ? -1 : 0);
        back = made - ((v.x - run.x) * run.dx + (v.z - run.z) * run.dz);
        watch(tick);
      }
      assert.ok(back >= 18, `${id}: ${type} stuck backing down after ${back.toFixed(1)} m`);
      assert.equal(v.hp, hp, `${id}: ${type} took damage on a hill`);
      for (let tick = 0; tick < 60; tick++) drive(system, v, 0, 1);
      const parked = clearance(world, field, v, halfWidth, -halfLength, halfLength);
      assert.ok(parked.min > -0.04 && parked.min < 0.05, `${id}: parked ${type} floats or sinks ${parked.min.toFixed(3)} m`);
      // The crew steps out onto the ground, not into it.
      const spot = system.exitSpot({ id: 'x', state: 'alive' }, v, vehicleDef(type).seats[0], false);
      assert.ok(system.bodyClear(spot.x, spot.y, spot.z) && !spot.ghost, `${id}: no clear way out of the ${type}`);
      system.respawnAt(v, v.spawn, v.team ?? 'alpha');   // out of the next run's way
    }
    assert.ok(worstSink < 0.12, `${id}: ${type} sinks ${worstSink.toFixed(3)} m while driving`);
    assert.ok(worstHover < 0.2, `${id}: ${type} floats ${worstHover.toFixed(3)} m while driving`);
    report.push(`${id} ${type}: sink ${(worstSink * 100).toFixed(1)} cm, float ${(worstHover * 100).toFixed(1)} cm, tilt ${steepest.toFixed(2)} rad`);
  }

  // 3. Nothing newly stuck: random straight runs, on the block ground and on the smooth one.
  const smoothField = world.groundField;
  for (const type of ['jeep', 'tank']) {
    const random = stream(type === 'jeep' ? 7 : 11);
    let tried = 0, passed = 0, lost = [], gained = 0;
    for (let attempt = 0; attempt < 600 && tried < 90; attempt++) {
      const yaw = random() * Math.PI * 2, run = { x: 60 + random() * (d.sx - 120), z: 60 + random() * (d.sz - 120), yaw, dx: -Math.sin(yaw), dz: -Math.cos(yaw) };
      const top = field.topY(Math.floor(run.x), Math.floor(run.z));
      if (top < 0) continue;
      const drivenOn = ground => {
        world.groundField = ground;
        const v = park(system, type, run.x, run.z, run.yaw, top + 1);
        let made = 0;
        if (system.clearHull(v, v.x, v.y, v.z) && system.placement(v, v.x, v.z) !== null) made = runStraight(system, v, run, 20, 6);
        world.groundField = smoothField;
        return made;
      };
      const blocks = drivenOn(() => null);
      if (blocks < 1) continue;   // no stance here on the block ground either
      const smooth = drivenOn(smoothField);
      tried++;
      if (blocks >= 20) { passed++; if (smooth < 20) lost.push(`${run.x.toFixed(1)},${run.z.toFixed(1)} yaw ${yaw.toFixed(2)}: ${smooth.toFixed(1)} m`); }
      else if (smooth >= 20) gained++;
    }
    report.push(`${id} ${type}: ${tried} random runs, ${passed} finished on blocks, ${lost.length} of them lost on smooth ground, ${gained} gained`);
    assert.ok(passed > 20, `${id}: too few finished block runs (${passed})`);
    assert.ok(lost.length <= passed * 0.04, `${id}: ${type} newly stuck on ${lost.length}/${passed}: ${lost.join(' | ')}`);
  }

  // 4. A helicopter sets down on a slope, lies on both skid ends and lifts off.
  let spot = null;
  for (let z = 60; z < d.sz - 60 && !spot; z += 4) {
    for (let x = 60; x < d.sx - 60 && !spot; x += 4) {
      const dz = field.surfaceY(x + 0.5, z - 2.5), up = field.surfaceY(x + 0.5, z + 3.5), mid = field.surfaceY(x + 0.5, z + 0.5);
      const lx = field.surfaceY(x - 1.5, z + 0.5), rx = field.surfaceY(x + 2.5, z + 0.5);
      if (dz === null || up === null || mid === null || lx === null || rx === null) continue;
      if (Math.abs(dz - up) < 0.8 || Math.abs(dz - up) > 1.4 || Math.abs(lx - rx) > 0.4) continue;
      if (Math.abs((dz + up) / 2 - mid) > 0.08) continue;
      if (openRun(world, field, x + 0.5, z + 0.5, 0, 1, 1, 5, 12)) spot = { x: x + 0.5, z: z + 0.5, y: mid };
    }
  }
  assert.ok(spot, `${id}: no open slope for a helicopter`);
  const heli = park(system, 'helicopter', spot.x, spot.z, 0, spot.y);
  Object.assign(heli, { y: heli.y + 0.8, grounded: false, vx: 0, vy: 0, vz: 0, rotorSpeed: 0, collective: 0 });
  const idle = { allowed: false, throttle: 0, steer: 0, brake: 0 };
  const hp = heli.hp;
  for (let i = 0; i < 120 * 3; i++) { system.contactClock += STEP; system.advanceAircraft(heli, null, {}, idle, STEP); }
  const skids = clearance(world, field, heli, 1.13, -2.66, 1.68);
  assert.ok(heli.grounded && heli.hp === hp, `${id}: the helicopter did not set down unharmed`);
  assert.ok(Math.abs(heli.pitch) > 0.08, `${id}: the helicopter stays level on a slope (pitch ${heli.pitch.toFixed(3)})`);
  assert.ok(skids.min > -0.03 && skids.front < 0.15 && skids.back < 0.15,
    `${id}: skids off the slope: min ${skids.min.toFixed(3)}, front ${skids.front.toFixed(3)}, back ${skids.back.toFixed(3)}`);
  report.push(`${id} helicopter: pitch ${heli.pitch.toFixed(2)} rad, skid ends ${(skids.front * 100).toFixed(1)} / ${(skids.back * 100).toFixed(1)} cm over the slope`);
  const rested = { x: heli.x, y: heli.y, z: heli.z };
  for (let i = 0; i < 120; i++) { system.contactClock += STEP; system.advanceAircraft(heli, null, {}, idle, STEP); }
  assert.ok(Math.hypot(heli.x - rested.x, heli.y - rested.y, heli.z - rested.z) < 0.01, `${id}: the parked helicopter creeps`);
  heli.occupantId = 'pilot';   // a crewed hull is awake
  for (let i = 0; i < 120 * 6; i++) {
    system.contactClock += STEP;
    system.advanceAircraft(heli, null, { vehicleLift: 1, yaw: heli.yaw, pitch: 0 }, { allowed: true, throttle: 0, steer: 0, brake: 0 }, STEP);
  }
  assert.ok(heli.y > spot.y + 3 && heli.hp === hp, `${id}: the helicopter does not lift off the slope (${(heli.y - spot.y).toFixed(1)} m)`);

  // Its wreck settles on the slope and then lies still to the last bit (else it is swept every substep).
  system.destroy(heli, null);
  for (let i = 0; i < 120 * 8; i++) { system.contactClock += STEP; system.advanceWreck(heli, STEP); }
  for (let i = 0; i < 6; i++) {
    const y = heli.y;
    system.advanceWreck(heli, STEP);
    assert.ok(Object.is(heli.y, y), `${id}: the helicopter wreck keeps moving by ${heli.y - y}`);
  }

  // 5. A titan walks a hill up and back, never airborne.
  const run = hills(world, field, 20, 3, 1, 5, id === 'fjord' ? { height: 7, maxRise: 8 } : {})[0];
  // Conquest has no titans here: the shared walker itself is what is checked.
  const titanWorld = { solidAt: (x, y, z) => system.solid(x, y, z), groundField: () => field, bounds: null, ceiling: Infinity };
  const titan = { type: 'titan_ion', x: run.x, y: 0, z: run.z, yaw: run.yaw, grounded: false, vx: 0, vy: 0, vz: 0, tfMove: createTitanMove() };
  titan.y = field.surfaceY(run.x, run.z) + 1;
  for (let i = 0; i < 120 * 2; i++) stepTitanWalk(titan, { piloted: true, aimYaw: run.yaw }, STEP, titanWorld);
  for (const [fwd, goal] of [[1, 20], [-1, 2]]) {
    let made = fwd > 0 ? 0 : 20;
    for (let i = 0; i < 120 * 15 && (fwd > 0 ? made < goal : made > goal); i++) {
      stepTitanWalk(titan, { fwd, piloted: true, aimYaw: run.yaw }, STEP, titanWorld);
      made = (titan.x - run.x) * run.dx + (titan.z - run.z) * run.dz;
      assert.ok(titan.grounded, `${id}: titan airborne ${made.toFixed(1)} m along`);
    }
    assert.ok(fwd > 0 ? made >= goal : made <= goal, `${id}: titan stuck ${made.toFixed(1)} m along`);
  }

  // 6. A long hull climbs out of a ford: its rear over the deep strip still holds the raised front.
  if (id === 'frontier') {
    const ford = FRONTIER_CROSSINGS.find(item => item.id === 'ford-north');
    const x = ford.x - 38, z = ford.z + 2.5, east = { x, z, dx: 1, dz: 0 };
    // The earlier runs left hulls standing about: back to their pads.
    for (const v of system.vehicles.values()) system.respawnAt(v, v.spawn, v.team ?? 'alpha');
    let y = 79;
    while (world.getBlock(Math.floor(x), y, Math.floor(z)) === AIR) y--;
    const gun = park(system, 'artillery', x, z, -Math.PI / 2, y + 1);
    const hp = gun.hp;
    for (let i = 0; i < 6; i++) drive(system, gun, 0);
    const made = runStraight(system, gun, east, 60, 14);
    assert.ok(made >= 60 && gun.hp === hp, `frontier: artillery stuck or hurt in the ford after ${made.toFixed(1)} m, ${hp - gun.hp} hp lost`);
    system.respawnAt(gun, gun.spawn, gun.team ?? 'alpha');
  }

  // 7. A titan leaves a one-voxel pit although the smooth rim lies more than a step above its floor.
  let pit = null;
  for (let z = 60; z < d.sz - 60 && !pit; z += 3) {
    for (let x = 60; x < d.sx - 60 && !pit; x += 3) {
      const h = field.topY(x, z);
      if (h < 0 || field.surfaceY(x + 4.5, z + 0.5) - (h + 1) < 0.3) continue;
      let open = true;
      for (let ox = -4; ox <= 9 && open; ox++) {
        for (let oz = -4; oz <= 4 && open; oz++) {
          const top = field.topY(x + ox, z + oz);
          open = top === h || ox > 3 && top === h + 1;
          for (let up = h + 2; up <= h + 12 && open; up++) open = world.getBlock(x + ox, up, z + oz) === AIR;
        }
      }
      if (open) pit = { x, z, h };
    }
  }
  assert.ok(pit, `${id}: no spot for a pit`);
  for (let ox = -3; ox <= 3; ox++) for (let oz = -3; oz <= 3; oz++) world.setBlock(pit.x + ox, pit.h, pit.z + oz, AIR);
  const walker = { type: 'titan_ion', x: pit.x + 0.5, y: pit.h, z: pit.z + 0.5, yaw: -Math.PI / 2, grounded: true, vx: 0, vy: 0, vz: 0, tfMove: createTitanMove() };
  for (let i = 0; i < 120 * 4 && walker.x < pit.x + 6.5; i++) stepTitanWalk(walker, { fwd: 1, piloted: true, aimYaw: walker.yaw }, STEP, titanWorld);
  assert.ok(walker.x >= pit.x + 6.5, `${id}: titan stuck in a pit at ${walker.x.toFixed(2)}, ${walker.y.toFixed(2)}`);
}
for (const line of report) console.log(line);
console.log('smooth vehicle test passed');
