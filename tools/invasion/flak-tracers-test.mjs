// High-visibility Flak & AA tracers (Invasion Carillon/Vigil/Requiem + Conquest/Invasion flak35):
// verifies full-length pinned tracers, extended lifetime, GPU far-pool comets & muzzle flares,
// lingering dark flak clouds, and Mobile AA flak35 shell streak sizing & remote pilot visibility.
//   node tools/invasion/flak-tracers-test.mjs
import assert from 'node:assert/strict';
import * as THREE from '../../public/js/vendor/three.module.js';
import { GameEngine } from '../../server/game.js';
import { TICK_MS } from '../../server/protocol/admission.js';
import { TracerFX } from '../../public/js/weapons/ballistics.js';
import { FLAK_SHELL_LOOK, ProjectileFX } from '../../public/js/weapons/projectiles.js';
import { VehicleFx } from '../../public/js/vehicles/vehicle-fx.js';
import { FLAK_TRACER, create as createRouter } from '../../public/js/invasion/fx/router.js';

let checks = 0;
const ok = (value, message) => { assert.ok(value, message); checks++; };
const eq = (actual, expected, message) => { assert.deepEqual(actual, expected, message); checks++; };

// --- 1. TracerFX custom life, pinned mode, and scaled muzzle flash ----------------------------
{
  const scene = new THREE.Scene();
  const tracers = new TracerFX(scene, () => 0);
  const dir = new THREE.Vector3(0.6, 0.8, 0).normalize();
  tracers.spawnTracer([10, 2, 10], dir, 120, { tracer: { color: '#ff6e1a', width: 3.6, len: 220, life: 0.28, pinned: true } }, null, 1, 0, true);
  const slot = tracers.tracers.find(t => t.active);
  ok(slot, 'flak tracer activates in pool');
  ok(Math.abs(slot.life - 0.28) < 1e-6, `flak tracer honors custom life (${slot.life})`);
  eq(slot.pinned, true, 'flak tracer stays pinned to muzzle');
  ok(Math.abs(slot.len - 120) < 1e-6, `flak tracer keeps full 120 m length (${slot.len})`);
  ok(slot.w >= 0.09 && slot.w <= 0.14, `flak tracer is crisp up close yet readable at altitude (${slot.w.toFixed(3)} m)`);

  // Still active after 0.20 s (well past old 0.07 s disappearance) and gone past 0.30 s.
  tracers.update(0.20);
  eq(slot.active, true, 'flak tracer still lingers after 200 ms');
  tracers.update(0.12);
  eq(slot.active, false, 'flak tracer retires cleanly after its lifetime');

  tracers.spawnFlash([10, 2, 10], [dir.x, dir.y, dir.z], 0, 2.5);
  const flash = tracers.flashes.find(f => f.active);
  ok(flash && flash.size >= 1.3 && flash.life > 0.08, `flak muzzle flash scales up and lingers (${flash?.size.toFixed(2)} m, ${flash?.life.toFixed(3)} s)`);
  tracers.dispose();
}

// --- 2. Invasion fx/router.js flak shots & airbursts ------------------------------------------
{
  const scene = new THREE.Scene();
  const root = new THREE.Group();
  scene.add(root);
  const tracers = new TracerFX(scene, () => 0);
  const farTracers = [], farBursts = [], particles = [], sparks = [], blasts = [];
  const ctx = {
    root,
    camera: new THREE.PerspectiveCamera(70, 16 / 9),
    effects: {
      tracers,
      impacts: { spawnParticles: (...args) => sparks.push(args) },
      projectiles: { explosions: { spawn: (...args) => blasts.push(args) } },
    },
    particles: { emit: (kind, pos, params) => { particles.push({ kind, pos, params }); return 1; } },
    units: { shot() {}, kick() {}, death() {}, get() { return null; } },
    far: {
      clock: 12.5,
      FLAK: 0, FLASH: 1, KILL: 2, PUFF: 3, DEFENDER: 0, CHOIR: 1, SHELL: 2,
      tracer: (...args) => farTracers.push(args),
      burst: (...args) => farBursts.push(args),
    },
  };
  const router = createRouter(ctx);
  const flakStyle = ctx.fx.style('flak');
  ok(flakStyle.len >= 180, `flak style spans full AA range (${flakStyle.len} m, no 26 m truncation)`);
  ok(flakStyle.width >= 3.2 && flakStyle.width <= 4.5, `flak style width readable at range without blinding cockpit (${flakStyle.width})`);
  ok(flakStyle.life >= 0.25, `flak style lifetime lingers (${flakStyle.life} s)`);
  eq(flakStyle.pinned, true, 'flak style pins origin to firing AA gun');

  // Simulate two consecutive Carillon shots at a helicopter 95 m away and 32 m up.
  router.onEvent(['shot', 1, 100, 34, 160, 190, 66, 160, 'flak']);
  router.onEvent(['shot', 1, 100, 34, 160, 192, 68, 161, 'flak']);
  const activeTracers = tracers.tracers.filter(t => t.active);
  eq(activeTracers.length, 2, 'both flak shots spawned full-length TracerFX ribbons');
  ok(activeTracers[0].len > 90 && activeTracers[0].pinned, `first flak ribbon spans muzzle to aircraft (${activeTracers[0].len.toFixed(1)} m)`);
  eq(farTracers.length, 2, 'both flak shots also launched GPU flying comets on ctx.far');
  ok(farTracers[0][0] !== farTracers[1][0], 'flak comets alternate crimson/amber for high visual contrast');
  const shotLen = Math.hypot(90, 32, 0);
  ok(farTracers[0][8] <= shotLen / FLAK_TRACER.speed + 0.01, `flak comet ends at target without overshooting cockpit (${farTracers[0][8].toFixed(3)} s)`);
  ok(farTracers[0][11] === FLAK_TRACER.minWidth && FLAK_TRACER.minWidth <= 0.14, 'GPU flak comet stays sleek up close');
  eq(farBursts.filter(b => b[0] === ctx.far.FLASH).length, 2, 'each flak shot triggers a bright ground muzzle flare');
  ok(particles.some(p => p.kind === 'smoke'), 'flak shots emit atmospheric muzzle/mid-path smoke wisps');

  // Simulate a fused flak airburst near the aircraft.
  router.onEvent(['boom', 190, 66, 160, 6, 'flak']);
  ok(farBursts.some(b => b[0] === ctx.far.FLAK && b[6] >= 4.5), 'flak airburst spawns a hanging dark flak cloud');
  ok(farBursts.some(b => b[0] === ctx.far.FLASH && b[6] >= 5), 'flak airburst spawns an incendiary core flash');
  ok(particles.some(p => p.kind === 'smoke' && p.params?.scale >= 1.5), 'flak airburst emits dense dark smoke puff');
  ok(sparks.length >= 3, 'flak airburst throws bright sparks');
  router.dispose();
  tracers.dispose();
}

// --- 3. Conquest / Invasion Mobile AA (flak35) shell streaks & VehicleFx ----------------------
{
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(70, 16 / 9);
  camera.position.set(0, 120, 0); // air pilot ~120 m overhead
  const projectiles = new ProjectileFX(scene, () => 0, { camera });
  ok(projectiles.launch({ pid: 'flak-1', type: 'seed', vehicleWeapon: 'flak35', o: [0, 2, 0], v: [0, 320, 0], g: 4, fuse: 1500 }), 'flak35 shell launches');
  ok(projectiles.launch({ pid: 'tank-1', type: 'shell', vehicleWeapon: 'tankAP', o: [10, 2, 0], v: [220, 0, 0], g: 9.8, fuse: 2000 }), 'regular tank shell launches');
  projectiles.update(0.05);
  projectiles.update(0.05);
  const flakProj = projectiles.projectiles.get('flak-1');
  const tankProj = projectiles.projectiles.get('tank-1');
  ok(flakProj?.flak === true && tankProj?.flak === false, 'flak35 is distinguished from regular tank shells');
  const flakCore = flakProj.group.userData.streak.core;
  const flakGlow = flakProj.group.userData.streak.glow;
  const tankCore = tankProj.group.userData.streak.core;
  ok(flakCore.scale.z > tankCore.scale.z * 2, `flak35 streak is >2x longer than stock shell (${flakCore.scale.z.toFixed(1)} vs ${tankCore.scale.z.toFixed(1)} m)`);
  ok(flakCore.scale.x > FLAK_SHELL_LOOK.coreWidth * 1.3, `flak35 core widens with distance for aerial readability (${flakCore.scale.x.toFixed(2)} m)`);
  ok(flakGlow.scale.x > FLAK_SHELL_LOOK.glowWidth * 1.3, `flak35 glow widens with distance (${flakGlow.scale.x.toFixed(2)} m)`);

  // VehicleFx: remote flak35 fire emits pinned origin tracer + flash; self fire keeps AA gunner optics clean.
  // Solid wall at x >= 35 (height y < 20) verifies low shots clip at solid geometry while open-sky shots span full 180 m.
  const tracers = new TracerFX(scene, () => 0);
  const emitted = [];
  const wallGetBlock = (x, y) => (x >= 35 && y >= 0 && y < 20 ? 1 : 0);
  const vfx = new VehicleFx({
    scene,
    tracers,
    getBlock: wallGetBlock,
    fx: { emit: (kind, pos, params) => emitted.push({ kind, pos, params }), addEmitter: () => null, removeEmitter: () => {} },
  });
  vfx.selfId = 'pilot-1';
  vfx.handleEvent({ kind: 'shoot', id: 'aa-gunner', vehicleId: 'aa-1', mount: 'main', vehicleWeapon: 'flak35', o: [20, 4, 20], d: [0, 0.85, -0.52] });
  const remoteTracer = tracers.tracers.find(t => t.active);
  ok(remoteTracer && remoteTracer.pinned && remoteTracer.len === 180 && remoteTracer.life >= 0.25,
    `open-sky remote flak35 shot spans full 180 m pinned origin tracer (${remoteTracer?.len} m, ${remoteTracer?.life} s)`);
  ok(tracers.flashes.some(f => f.active && f.size >= 1.2), 'remote flak35 shot spawns bright distance-readable muzzle flash');

  // Low horizontal flak35 shot into the solid wall at x = 35 clips cleanly at 15 m instead of piercing through.
  tracers.reset();
  vfx.handleEvent({ kind: 'shoot', id: 'aa-gunner', vehicleId: 'aa-1', mount: 'main', vehicleWeapon: 'flak35', o: [20, 4, 20], d: [1, 0, 0] });
  const clippedTracer = tracers.tracers.find(t => t.active);
  ok(clippedTracer && clippedTracer.pinned && clippedTracer.len >= 14.9 && clippedTracer.len <= 15.1,
    `low flak35 pinned tracer clips cleanly at solid voxel wall (${clippedTracer?.len?.toFixed(2)} m)`);

  // Self flak35 shot does not spawn a huge pinned tracer in front of the gunner's own reticle.
  tracers.reset();
  vfx.handleEvent({ kind: 'shoot', id: 'pilot-1', vehicleId: 'aa-1', mount: 'main', vehicleWeapon: 'flak35', o: [20, 4, 20], d: [0, 0.85, -0.52] });
  eq(tracers.tracers.some(t => t.active), false, 'AA gunner own view stays uncluttered by pinned origin ribbon');

  // Flak airburst in sky produces dense dark smoke cloud + fire + sparks.
  emitted.length = 0;
  vfx.handleEvent({ kind: 'projectileExplode', pid: 'flak-1', vehicleWeapon: 'flak35', x: 20, y: 70, z: -20 });
  ok(emitted.some(e => e.kind === 'smoke' && e.params.count >= 12 && e.params.scale >= 2), 'flak35 airburst emits thick dark flak cloud');
  ok(emitted.some(e => e.kind === 'fire' && e.params.scale >= 1.2), 'flak35 airburst emits bright incendiary core');
  ok(emitted.some(e => e.kind === 'spark' && e.params.count >= 10), 'flak35 airburst emits visible spark shower');

  vfx.dispose();
  tracers.dispose();
  projectiles.dispose();
}

// --- 4. Server end-to-end: Carillon firing at airborne gunship emits full-length flak shots ----
{
  const SX = 460, SY = 48, SZ = 140, GROUND = 2, EAST = -Math.PI / 2;
  const spot = (x, z) => ({ x: x + 0.5, y: GROUND, z: z + 0.5 });
  const ring = (x, z) => Array.from({ length: 8 }, (_, i) => ({ ...spot(x + Math.round(Math.cos(i * Math.PI / 4) * 5), z + Math.round(Math.sin(i * Math.PI / 4) * 5)), yaw: 0 }));
  const lineRow = (n, flag, x) => ({
    n, name: `LINE ${n}`, flag, post: { ...spot(x, 70), radius: 12 },
    buildZone: { x0: x, z0: 20, x1: x + 70, z1: 120 },
    spawns: [{ side: 'center', x: x + 100, z: 62, w: 16, d: 14 }],
    deploy: ring(x - 25, 70), airEntry: [{ x: x + 110, y: 30, z: 70 }],
    vehiclePads: [{ id: `line${n}-helicopter`, type: 'helicopter', x: x - 43.5, y: GROUND + 0.02, z: 20.5, yaw: EAST }],
  });
  const mapMeta = {
    id: 'longwatch', dimensions: { sx: SX, sy: SY, sz: SZ },
    spawns: { conquest: { alpha: ring(30, 70), bravo: ring(400, 70) } },
    invasion: { lines: [lineRow(1, 'E', 300), lineRow(2, 'D', 190), lineRow(3, 'C', 80)], forge: null },
    conquest: { version: 2, bases: {}, combatArea: { minX: 2, maxX: SX - 2, minZ: 2, maxZ: SZ - 2 }, vehicleSpawns: [],
      flags: [{ id: 'C', name: 'C', ...spot(80, 70), radius: 12, home: 'alpha', spawns: ring(55, 70) },
        { id: 'D', name: 'D', ...spot(190, 70), radius: 12, home: 'alpha', spawns: ring(165, 70) },
        { id: 'E', name: 'E', ...spot(300, 70), radius: 12, home: 'alpha', spawns: ring(275, 70) }] },
  };
  const cells = new Uint8Array(SX * SY * SZ);
  const idx = (x, y, z) => (y * SZ + z) * SX + x;
  for (let x = 0; x < SX; x++) for (let z = 0; z < SZ; z++) for (let y = 0; y < GROUND; y++) cells[idx(x, y, z)] = 1;
  const world = { dimensions: { sx: SX, sy: SY, sz: SZ }, getBlock: (x, y, z) => (x < 0 || z < 0 || x >= SX || z >= SZ || y < 0 ? 1 : y >= SY ? 0 : cells[idx(x, y, z)]), setBlock: () => true, findSpawns: () => [spot(20, 20)] };

  const fxEvents = [];
  const game = new GameEngine({ mode: 'conquest', conquestVariant: 'invasion', mapMeta, world,
    broadcast: snap => { for (const ev of snap.events) if (ev.kind === 'inv_fx') fxEvents.push(...ev.list); } });
  const policy = game.mode.policy, units = policy.units, vehicles = game.vehicles;
  policy.lines.step = () => {};
  for (let t = 0; t < 600; t += TICK_MS) game.step(TICK_MS);
  game.addClient('h1', 'h1');
  const pilot = game.entities.get('h1');
  policy.waves.wave = 8; policy.waves.phase = 'build'; policy.waves.phaseEndsAt = 1e15;
  for (let t = 0; t < 1500; t += TICK_MS) game.step(TICK_MS);
  const heli = [...vehicles.vehicles.values()].find(v => v.type === 'gunship' && v.hp > 0 && !v.padInactive);
  ok(heli, 'gunship active on rear pad');
  Object.assign(pilot, { x: heli.x, y: GROUND, z: heli.z + 2.2, hp: 100, state: 'alive', spawnProtected: false, spawnProtectedUntil: 0 });
  ok(vehicles.enter(pilot, heli.id), 'pilot boards gunship');
  units.spawn('carillon', 392.5, GROUND, 70.5, { force: true, yaw: -EAST });
  for (let t = 0; t < 5000; t += TICK_MS) {
    Object.assign(heli, { x: 318.5, y: GROUND + 26, z: 70.5, yaw: EAST, pitch: 0, roll: 0, grounded: false, vx: 0, vy: 0, vz: 0, hp: 1400 });
    pilot.input = { seq: 1, keys: {}, yaw: EAST, pitch: 0, viewYaw: EAST, vehicleControlId: heli.id, vehicleControlSeatId: 'driver' };
    game.step(TICK_MS);
  }
  const flakShots = fxEvents.filter(row => row[0] === 'shot' && row[8] === 'flak');
  const flakBooms = fxEvents.filter(row => row[0] === 'boom' && row[5] === 'flak');
  ok(flakShots.length >= 10, `Carillon emits rapid flak shots (${flakShots.length})`);
  ok(flakBooms.length >= 1, `Carillon emits fused flak airbursts (${flakBooms.length})`);
  const dist = Math.hypot(flakShots[0][5] - flakShots[0][2], flakShots[0][6] - flakShots[0][3], flakShots[0][7] - flakShots[0][4]);
  ok(dist > 60, `Carillon flak shot segment spans full distance to helicopter (${dist.toFixed(1)} m)`);
}

console.log(`invasion flak tracers: ${checks} checks passed`);
