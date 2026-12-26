#!/usr/bin/env node
// Strategic Top-Down Build View tests: camera pose math, pan/zoom/orbit/clamping,
// screen-to-world raycast picking, build/level tool toggling, perspective switching,
// pointer-lock & overlay block handoff, assault phase cleanup, and server build-phase reach.
//   node tools/invasion/strategic-build-test.mjs
import assert from 'node:assert/strict';
import * as THREE from '../../public/js/vendor/three.module.js';
import { FakeElement, installFakeDom, fire } from '../lib/fake-dom.mjs';
import { GameEngine } from '../../server/game.js';
import { TICK_MS } from '../../server/protocol/admission.js';
import { createMapState, getMapMeta } from '../../shared/world/templates.js';
import { formatInvasionAction, parseInvasionAction } from '../../shared/invasion/actions.js';
import {
  STRATEGIC_CONFIG, OVERLAY_BLOCK_KEY,
  applyStrategicOrbit, applyStrategicPan, applyStrategicZoom, blendPoseScalar,
  clampStrategicFocus, defaultStrategicYaw, initialStrategicFocus, rayPlaneY,
  screenToWorldRay, strategicBasis, strategicBounds, strategicCameraPose,
} from '../../public/js/invasion/build/strategic.js';
import { create as createBuild } from '../../public/js/invasion/build/index.js';

let checks = 0;
const ok = (value, msg) => { assert.ok(value, msg); checks++; };
const eq = (a, b, msg) => { assert.deepEqual(a, b, msg); checks++; };
const approx = (a, b, eps = 1e-3, msg = '') => { assert.ok(Math.abs(a - b) <= eps, `${msg} (${a} vs ${b})`); checks++; };

// ---- 1. Pure camera pose, bounds, pan, zoom, orbit, raycast math --------------------------------
{
  const line = {
    n: 1,
    post: { x: 760, y: 12, z: 160 },
    buildZone: { x0: 752, z0: 40, x1: 846, z1: 280 },
    spawns: [{ side: 'center', x: 890, z: 152, w: 16, d: 16 }],
  };
  approx(defaultStrategicYaw(line), -Math.PI / 2, 1e-4, 'default yaw faces +X (enemy side)');
  const southLine = { post: { x: 100, y: 10, z: 100 }, spawns: [{ x: 96, z: 180, w: 8, d: 8 }] };
  approx(Math.abs(defaultStrategicYaw(southLine)), Math.PI, 1e-4, 'south spawns face +Z');

  const b = strategicBounds(line.buildZone, { sx: 1024, sz: 320 }, 40);
  eq(b, { x0: 712, x1: 886, z0: 4, z1: 316 }, 'bounds expand build zone and clamp to map');

  const f = initialStrategicFocus({ x: 780, y: 12, z: 150 }, line, () => 12);
  ok(f.x >= line.buildZone.x0 && f.x <= line.buildZone.x1 && f.z === 150 && f.y === 12, 'near player keeps focus near player inside zone');
  const far = initialStrategicFocus({ x: 200, y: 12, z: 150 }, line, () => 14);
  eq(far, { x: 799, y: 14, z: 160 }, 'far player frames front build zone center');

  const state = { focus: { x: 800, y: 12, z: 160 }, height: 48, yaw: -Math.PI / 2, pitch: STRATEGIC_CONFIG.defaultPitch, fov: STRATEGIC_CONFIG.fov };
  const pose = strategicCameraPose(state);
  ok(pose.x < state.focus.x && pose.y === 60 && Math.abs(pose.z - 160) < 1e-3, 'camera sits behind and above focus');

  // Verify camera center ray lands directly on `state.focus`.
  const cam = new THREE.PerspectiveCamera(pose.fov, 16 / 9, 0.1, 400);
  cam.position.set(pose.x, pose.y, pose.z);
  cam.rotation.set(pose.pitch, pose.yaw, 0, 'YXZ');
  cam.updateMatrixWorld();
  const rect = { left: 0, top: 0, width: 1440, height: 900 };
  const centerRay = screenToWorldRay(THREE, cam, 720, 450, rect);
  const hitCenter = rayPlaneY(centerRay.origin, centerRay.dir, state.focus.y);
  approx(hitCenter.x, state.focus.x, 0.05, 'center screen ray hits focus.x');
  approx(hitCenter.z, state.focus.z, 0.05, 'center screen ray hits focus.z');

  // Offset right on screen moves +Z when facing +X; offset up moves +X.
  const rightRay = screenToWorldRay(THREE, cam, 1080, 450, rect);
  const hitRight = rayPlaneY(rightRay.origin, rightRay.dir, state.focus.y);
  ok(hitRight.z > state.focus.z + 5, 'right of screen picks +Z (south when facing east)');
  const topRay = screenToWorldRay(THREE, cam, 720, 200, rect);
  const hitTop = rayPlaneY(topRay.origin, topRay.dir, state.focus.y);
  ok(hitTop.x > state.focus.x + 5, 'top of screen picks +X (toward enemy)');

  // Panning respects basis, boost, and bounds.
  const basis = strategicBasis(-Math.PI / 2);
  approx(basis.forward.x, 1, 1e-5, 'forward is +X');
  approx(basis.right.z, 1, 1e-5, 'right is +Z');
  const beforeX = state.focus.x;
  applyStrategicPan(state, 0, 1, 0.5, false, b);
  ok(state.focus.x > beforeX + 10, 'forward pan moves +X');
  const boostBefore = state.focus.x;
  applyStrategicPan(state, 0, 1, 0.5, true, b);
  ok((state.focus.x - boostBefore) > (boostBefore - beforeX) * 1.5, 'shift boost accelerates pan');
  applyStrategicPan(state, 0, 1, 50, true, b);
  eq(state.focus.x, b.x1, 'pan clamps cleanly to upper bound');
  clampStrategicFocus(state.focus, b);
  ok(state.focus.x <= b.x1 && state.focus.x >= b.x0, 'clamp keeps focus in bounds');

  // Zoom clamps and biases toward cursor anchor on zoom-in.
  state.focus.x = 780; state.focus.z = 160; state.height = 60;
  applyStrategicZoom(state, -2, { x: 820, z: 200 }, b);
  ok(state.height < 50 && state.focus.x > 780 && state.focus.z > 160, 'zoom-in lowers height and pulls toward anchor');
  applyStrategicZoom(state, -50, null, b);
  eq(state.height, STRATEGIC_CONFIG.minHeight, 'zoom-in clamps to minHeight');
  applyStrategicZoom(state, 50, null, b);
  eq(state.height, STRATEGIC_CONFIG.maxHeight, 'zoom-out clamps to maxHeight');

  // Orbit clamps pitch cleanly.
  applyStrategicOrbit(state, Math.PI / 4, -5);
  eq(state.pitch, STRATEGIC_CONFIG.minPitch, 'pitch clamps to minPitch');
  applyStrategicOrbit(state, 0, 5);
  eq(state.pitch, STRATEGIC_CONFIG.maxPitch, 'pitch clamps to maxPitch');

  // Transition blend eases smoothly from 0 to 1.
  const mid = blendPoseScalar({ x: 0, y: 2, z: 0, fov: 75 }, { x: 0, y: 50, z: 0, fov: 52 }, 0.5);
  ok(mid.y > 35 && mid.y < 50 && mid.fov < 65 && mid.fov > 52, 'cubic ease-out transition interpolates smoothly');
  eq(rayPlaneY({ x: 0, y: 10, z: 0 }, { x: 1, y: 0, z: 0 }, 5), null, 'parallel ray returns null');
}

// ---- 2. Controller lifecycle, HUD DOM, picking, leveling, perspective toggle, cleanup -----------
{
  const dom = installFakeDom({ width: 1440 });
  // ui.js mounts static SVG strings via innerHTML; stub innerHTML storage for this test only.
  const origHtml = Object.getOwnPropertyDescriptor(FakeElement.prototype, 'innerHTML');
  Object.defineProperty(FakeElement.prototype, 'innerHTML', {
    configurable: true,
    get() { return this._rawHtml ?? ''; },
    set(v) { this._rawHtml = String(v); if (v === '') this.replaceChildren(); },
  });
  const canvas = dom.document.createElement('canvas');
  canvas.getBoundingClientRect = () => ({ left: 0, top: 0, width: 1440, height: 900 });
  dom.document.body.appendChild(canvas);

  const actions = [];
  const overlayBlocks = new Map();
  let lockRequests = 0, exitRequests = 0, buildModeFlag = false;
  const input = {
    canvas,
    usesTouchControls: () => false,
    setBuildMode: on => { buildModeFlag = !!on; },
    isBuildMode: () => buildModeFlag,
    consumePlaceRequest: () => false,
    consumeBuildToggle: () => null,
    consumeBuildRotate: () => false,
    consumeBuyMenuRequest: () => false,
    requestLock: () => { lockRequests++; },
    exit: () => { exitRequests++; },
    _canReadGameplay: () => !overlayBlocks.get(OVERLAY_BLOCK_KEY),
    wheelActive: false,
    uiCaptured: false,
    isGrenadePouchOpen: () => false,
  };
  const zone = { x0: 752, z0: 40, x1: 846, z1: 280 };
  const GROUND = 12;
  const scene = { fog: { density: 0.01 } };
  const camera = new THREE.PerspectiveCamera(75, 1440 / 900, 0.1, 400);
  camera.position.set(780, GROUND + 1.6, 160);
  const root = new THREE.Group();
  let phase = 'build', supply = 4000;
  let structures = [['s1', 'mgturret', 1, 790, GROUND, 160, 0, 500, 700, 1, 0, 0, 0, 0, 0]];
  const ctx = {
    THREE, root, scene, camera, input,
    renderer: { domElement: canvas },
    selfId: 'p1',
    self: { state: 'alive', hp: 100 },
    player: { alive: true, pos: { x: 780, y: GROUND, z: 160 }, shotYaw: -Math.PI / 2, shotPitch: -0.1 },
    players: [],
    units: { units: new Map() },
    match: { phase: 'live' },
    get state() { return { phase, front: 1, supply, structures, calls: {}, belts: {} }; },
    snapshot: { serverNow: 1000 },
    mapMeta: {
      dimensions: { sx: 1024, sy: 64, sz: 320 },
      invasion: { lines: [{ n: 1, post: { x: 760, y: GROUND, z: 160 }, buildZone: zone, spawns: [{ x: 890, z: 152, w: 16, d: 16 }], deploy: [] }] },
    },
    app: {
      hud: { settingsOpen: false, isBuyMenuOpen: () => false },
      session: {
        phase: 'live', disconnected: false,
        get gameplayInputEnabled() { return !overlayBlocks.get(OVERLAY_BLOCK_KEY); },
        setOverlayBlock(key, on) { overlayBlocks.set(key, !!on); if (on) input.exit(); },
      },
      vehicleController: { active: false },
      killcam: { active: false },
      conquestHud: { bigMap: { open: false } },
    },
    cameraOverride: null,
    getBlock: (x, y) => (y < GROUND ? 3 : 0),
    groundAt: () => GROUND,
    worldview: {
      pickSolidRay(origin, dir, maxDist) {
        const hit = rayPlaneY(origin, dir, GROUND);
        if (!hit || hit.t > maxDist) return null;
        return { x: Math.floor(hit.x), y: GROUND - 1, z: Math.floor(hit.z), nx: 0, ny: 1, nz: 0, t: hit.t, ground: true };
      },
    },
    act: raw => { actions.push(raw); return true; },
  };

  const mod = createBuild(ctx);
  let clock = 1000;
  const tick = (dt = 0.05) => {
    clock += dt * 1000;
    ctx.cameraOverride?.(camera, dt);
    mod.onState(ctx.state);
    mod.update(dt, { dt, now: clock, camera, state: ctx.state, match: ctx.match, self: ctx.self });
  };
  tick();
  eq(mod.debugState().mode, 'idle', 'starts idle');

  // Press B during build phase -> opens Strategic Top-Down Build View!
  fire(dom.window, 'keydown', { code: 'KeyB', target: dom.document.body });
  tick();
  eq(mod.debugState().mode, 'build', 'B enters build mode');
  eq(mod.debugState().strategic.active, true, 'enters Strategic Top-Down View in build phase');
  eq(overlayBlocks.get(OVERLAY_BLOCK_KEY), true, 'sets overlay block to free cursor without pause menu');
  ok(exitRequests >= 1, 'releases pointer lock on entry');
  ok(dom.document.body.classList.contains('invb-strategic'), 'adds invb-strategic body class');
  ok(typeof ctx.cameraOverride === 'function', 'installs cameraOverride');
  for (let i = 0; i < 12; i++) tick(0.05);
  ok(camera.position.y > GROUND + 30, `camera rises overhead (y=${camera.position.y.toFixed(1)})`);
  ok(scene.fog.density < 0.01, 'fog thins while looking from above');

  // Verify Option C UI elements rendered cleanly.
  const topSwitch = dom.document.querySelector('.invb-strat-top');
  const rail = dom.document.querySelector('.invb-strat-rail');
  const levelBtn = dom.document.querySelector('.invb-level-pill');
  ok(topSwitch && !topSwitch.hidden, 'top segmented perspective bar visible');
  ok(rail && !rail.hidden, 'right action rail visible');
  eq(levelBtn.dataset.active, '0', 'level tool starts inactive');

  // Click on canvas in build tool -> places wall at raycasted world cell!
  actions.length = 0;
  fire(dom.window, 'pointerdown', { button: 0, clientX: 720, clientY: 450, pointerType: 'mouse', target: canvas });
  fire(dom.window, 'pointerup', { button: 0, clientX: 720, clientY: 450, pointerType: 'mouse', target: canvas });
  tick();
  ok(actions.some(a => a.startsWith('inv:build:wall:')), `clicking world places wall (${actions.join(', ')})`);

  // Press F in Strategic View -> switches to LEVEL GROUND tool; clicking world sends inv:level!
  actions.length = 0;
  fire(dom.window, 'keydown', { code: 'KeyF', target: dom.document.body });
  tick();
  eq(mod.debugState().strategic.tool, 'level', 'F toggles level ground tool');
  eq(levelBtn.dataset.active, '1', 'LEVEL button highlights active');
  clock += 500;
  fire(dom.window, 'pointerdown', { button: 0, clientX: 720, clientY: 450, pointerType: 'mouse', target: canvas });
  fire(dom.window, 'pointerup', { button: 0, clientX: 720, clientY: 450, pointerType: 'mouse', target: canvas });
  tick();
  ok(actions.some(a => a.startsWith('inv:level:')), `clicking world in level tool sends inv:level (${actions.join(', ')})`);

  // Selecting a structure key (Digit8 = MG Turret) switches cleanly back to build tool!
  fire(dom.window, 'keydown', { code: 'Digit8', target: dom.document.body });
  tick();
  eq(mod.debugState().strategic.tool, 'build', 'selecting a structure leaves level tool');
  eq(mod.debugState().kind, 'mgturret', 'selects MG turret');

  // Press C -> switches smoothly to First-Person Build View (stays in build mode, relocks pointer).
  const locksBefore = lockRequests;
  fire(dom.window, 'keydown', { code: 'KeyC', target: dom.document.body });
  tick();
  eq(mod.debugState().mode, 'build', 'stays in build mode');
  eq(mod.debugState().strategic.active, false, 'switches to First-Person Build View');
  eq(overlayBlocks.get(OVERLAY_BLOCK_KEY), false, 'clears overlay block on switch to FP');
  ok(lockRequests > locksBefore, 'requests pointer lock on switch to FP');
  ok(!dom.document.body.classList.contains('invb-strategic'), 'removes invb-strategic body class');

  // Press C again -> switches back into Strategic Top-Down Build View!
  fire(dom.window, 'keydown', { code: 'KeyC', target: dom.document.body });
  tick();
  eq(mod.debugState().strategic.active, true, 'C switches back to Strategic Top-Down View');

  // Press Escape -> exits build mode & strategic view cleanly without getting stuck!
  const locksBeforeEsc = lockRequests;
  fire(dom.window, 'keydown', { code: 'Escape', target: dom.document.body });
  tick();
  eq(mod.debugState().mode, 'idle', 'Escape exits build mode');
  eq(mod.debugState().strategic.active, false, 'Escape exits strategic view');
  eq(overlayBlocks.get(OVERLAY_BLOCK_KEY), false, 'Escape clears overlay block');
  ok(lockRequests > locksBeforeEsc, 'Escape requests pointer lock back');
  for (let i = 0; i < 10; i++) tick(0.05);
  eq(ctx.cameraOverride, null, 'cameraOverride clears cleanly after exit transition');
  approx(scene.fog.density, 0.01, 1e-6, 'scene fog density restored');

  // Re-enter strategic view, then simulate phase transition build -> assault -> immediate exit!
  fire(dom.window, 'keydown', { code: 'KeyB', target: dom.document.body });
  tick();
  eq(mod.debugState().strategic.active, true, 're-entered strategic view');
  phase = 'assault';
  tick();
  eq(mod.debugState().mode, 'idle', 'assault phase exits build mode');
  eq(mod.debugState().strategic.active, false, 'assault phase closes strategic view immediately');
  eq(overlayBlocks.get(OVERLAY_BLOCK_KEY), false, 'assault clears overlay block');

  // Opening build mode during assault stays in First-Person Build View!
  fire(dom.window, 'keydown', { code: 'KeyB', target: dom.document.body });
  tick();
  eq(mod.debugState().mode, 'build', 'can still field-build during assault');
  eq(mod.debugState().strategic.active, false, 'does not force top-down during assault');

  mod.dispose();
  if (origHtml) Object.defineProperty(FakeElement.prototype, 'innerHTML', origHtml);
  dom.restore();
}

// ---- 3. Server-authoritative strategic build-phase reach on real Longwatch map ------------------
{
  const mapMeta = getMapMeta('longwatch'), world = createMapState('longwatch');
  const game = new GameEngine({ mode: 'conquest', conquestVariant: 'invasion', mapMeta, world, broadcast: () => {} });
  const policy = game.mode.policy;
  for (const sys of [policy.wardamage, policy.allies, policy.outposts, policy.pickups]) sys.tick = () => {};
  policy.waves.step = () => null;
  policy.lines.step = () => {};
  const run = ms => { for (let t = 0; t < ms - 1e-6; t += TICK_MS) game.step(TICK_MS); };
  const ground = (x, z) => policy.units.api.groundY(x + 0.5, z + 0.5);
  game.addClient('h1', 'h1');
  const me = game.entities.get('h1');
  const line = policy.lines.frontLine(), zone = line.def.buildZone;
  // Stand near the north edge of the front build zone, then build & level at the far south end (>100m away).
  const northZ = zone.z0 + 14, southZ = zone.z1 - 24, buildX = Math.floor((zone.x0 + zone.x1) * 0.5);
  Object.assign(me, { x: buildX + 0.5, y: ground(buildX, northZ), z: northZ + 0.5, vx: 0, vy: 0, vz: 0, hp: 100, state: 'alive', spawnProtectedUntil: 0 });
  run(200);
  policy.economy.set(20000);
  const act = a => policy.invasionAction(me, parseInvasionAction(formatInvasionAction(a)));

  const farDist = Math.hypot(me.x - buildX, me.z - southZ);
  ok(farDist > 100, `far south spot is ${farDist.toFixed(0)}m from player`);
  const placed = act({ type: 'build', kind: 'wall', x: buildX, y: ground(buildX, southZ), z: southZ, facing: 0 });
  ok(placed.ok, `strategic build across front zone succeeds in build phase (${placed.reason})`);
  const s = policy.structures.list().find(item => item.x === buildX && item.z === southZ);
  ok(!!s, 'structure exists on authoritative server');
  policy.structures.damage(s.id, 400, null);
  ok(act({ type: 'repair', id: s.id }).ok, 'strategic repair across front zone succeeds in build phase');
  ok(act({ type: 'sell', id: s.id }).ok, 'strategic sell across front zone succeeds in build phase');

  // Outside the front zone is still refused!
  eq(act({ type: 'build', kind: 'wall', x: zone.x0 - 10, y: ground(zone.x0 - 10, northZ), z: northZ, facing: 0 }).reason, 'zone', 'outside front zone still refused');

  // During assault, far build & level are strictly refused with reach!
  policy.waves.phase = 'assault';
  eq(act({ type: 'build', kind: 'wall', x: buildX, y: ground(buildX, southZ), z: southZ, facing: 0 }).reason, 'reach', 'assault enforces BUILD_REACH');
  eq(act({ type: 'level', x: buildX, y: ground(buildX, southZ), z: southZ }).reason, 'reach', 'assault enforces earthworks reach');
}

console.log(`strategic build view: ${checks} checks passed`);
process.exit(0);
