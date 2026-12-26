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
import { BUILD_CATALOG, anchorForEnd, buildShape, wallRunSpan } from '../../shared/invasion/build.js';
import { raycastVoxels } from '../../shared/raycast.js';
import { refundOf } from '../../public/js/invasion/build/placement.js';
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
  let lockRequests = 0, focusRestores = 0, exitRequests = 0, buildModeFlag = false;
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
        restoreGameplayFocus() { focusRestores++; },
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

  // Clicking interactive Invasion HUD elements (.inv-lines, .xbf, .inv-codex, #scoreboard) never clicks through!
  actions.length = 0;
  for (const [tag, cls, id] of [['div', 'inv-lines', ''], ['div', 'xbf', ''], ['div', 'inv-codex', ''], ['div', '', 'scoreboard']]) {
    const el = dom.document.createElement(tag);
    if (cls) el.className = cls;
    if (id) el.id = id;
    dom.document.body.appendChild(el);
    fire(dom.window, 'pointerdown', { button: 0, clientX: 720, clientY: 450, pointerType: 'mouse', target: el });
    fire(dom.window, 'pointerup', { button: 0, clientX: 720, clientY: 450, pointerType: 'mouse', target: el });
    el.remove();
  }
  eq(actions.length, 0, 'interactive HUD elements block click-through placement');

  // Press C -> switches smoothly to First-Person Build View (stays in build mode, restores focus via session).
  const restoresBefore = focusRestores;
  fire(dom.window, 'keydown', { code: 'KeyC', target: dom.document.body });
  tick();
  eq(mod.debugState().mode, 'build', 'stays in build mode');
  eq(mod.debugState().strategic.active, false, 'switches to First-Person Build View');
  eq(overlayBlocks.get(OVERLAY_BLOCK_KEY), false, 'clears overlay block on switch to FP');
  ok(focusRestores > restoresBefore, 'calls session.restoreGameplayFocus on switch to FP');
  eq(lockRequests, 0, 'does not bypass session with raw input.requestLock');
  ok(!dom.document.body.classList.contains('invb-strategic'), 'removes invb-strategic body class');

  // Press C again -> switches back into Strategic Top-Down Build View!
  fire(dom.window, 'keydown', { code: 'KeyC', target: dom.document.body });
  tick();
  eq(mod.debugState().strategic.active, true, 'C switches back to Strategic Top-Down View');

  // Press Escape -> exits build mode & strategic view cleanly without getting stuck!
  const restoresBeforeEsc = focusRestores;
  fire(dom.window, 'keydown', { code: 'Escape', target: dom.document.body });
  tick();
  eq(mod.debugState().mode, 'idle', 'Escape exits build mode');
  eq(mod.debugState().strategic.active, false, 'Escape exits strategic view');
  eq(overlayBlocks.get(OVERLAY_BLOCK_KEY), false, 'Escape clears overlay block');
  ok(focusRestores > restoresBeforeEsc, 'Escape restores gameplay focus through session');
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

// ---- 2b. Mobile touch regressions: UI tap preview persistence, 1-tap build clean, pin & hold-sell ----
{
  const dom = installFakeDom({ width: 390 });
  dom.window.innerHeight = 844;
  const origHtml = Object.getOwnPropertyDescriptor(FakeElement.prototype, 'innerHTML');
  Object.defineProperty(FakeElement.prototype, 'innerHTML', {
    configurable: true,
    get() { return this._rawHtml ?? ''; },
    set(v) { this._rawHtml = String(v); if (v === '') this.replaceChildren(); },
  });
  const canvas = dom.document.createElement('canvas');
  canvas.getBoundingClientRect = () => ({ left: 0, top: 0, width: 390, height: 844 });
  dom.document.body.appendChild(canvas);

  const actions = [];
  const overlayBlocks = new Map();
  let buildModeFlag = false;
  const input = {
    canvas,
    usesTouchControls: () => true,
    setBuildMode: on => { buildModeFlag = !!on; },
    isBuildMode: () => buildModeFlag,
    consumePlaceRequest: () => false,
    consumeBuildToggle: () => null,
    consumeBuildRotate: () => false,
    consumeBuyMenuRequest: () => false,
    requestLock() {},
    exit() {},
    _canReadGameplay: () => !overlayBlocks.get(OVERLAY_BLOCK_KEY),
    wheelActive: false, uiCaptured: false, isGrenadePouchOpen: () => false,
  };
  const zone = { x0: 752, z0: 40, x1: 846, z1: 280 };
  const GROUND = 12;
  const camera = new THREE.PerspectiveCamera(75, 390 / 844, 0.1, 400);
  camera.position.set(790, GROUND + 1.6, 160);
  const root = new THREE.Group();
  let structures = [];
  const ctx = {
    THREE, root, scene: { fog: { density: 0.01 } }, camera, input,
    renderer: { domElement: canvas },
    selfId: 'p1', self: { state: 'alive', hp: 100 },
    player: { alive: true, pos: { x: 790, y: GROUND, z: 160 }, shotYaw: -Math.PI / 2, shotPitch: -0.1 },
    players: [], units: { units: new Map() }, match: { phase: 'live' },
    get state() { return { phase: 'build', front: 1, supply: 4000, structures, calls: {}, belts: {} }; },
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
        setOverlayBlock(key, on) { overlayBlocks.set(key, !!on); },
        restoreGameplayFocus() {},
      },
      vehicleController: { active: false }, killcam: { active: false }, conquestHud: { bigMap: { open: false } },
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
  const buildBtn = dom.document.querySelector('.invb-slot[data-id="build"]');
  fire(buildBtn, 'pointerdown', { pointerType: 'touch', target: buildBtn });
  for (let i = 0; i < 8; i++) tick(0.05);
  eq(mod.debugState().strategic.active, true, 'mobile tap BUILD enters strategic view');

  const overlays = root.getObjectByName('invasion-strategic-overlays');
  const brushGroup = overlays.children[0];
  const ghostGroup = root.getObjectByName('invasion-build-ghost');
  const verdict = dom.document.querySelector('.invb-verdict');
  const card = dom.document.querySelector('.invb-card');
  const cardClose = dom.document.querySelector('.invb-card-close');

  // Tap LEVEL pill on mobile -> must NOT latch overUi; amber brush & verdict stay visible!
  const levelBtn = dom.document.querySelector('.invb-level-pill');
  fire(dom.window, 'pointerdown', { pointerId: 1, pointerType: 'touch', target: levelBtn });
  fire(levelBtn, 'pointerdown', { pointerId: 1, pointerType: 'touch', target: levelBtn });
  fire(dom.window, 'pointerup', { pointerId: 1, pointerType: 'touch', target: levelBtn });
  tick();
  eq(mod.debugState().strategic.tool, 'level', 'mobile tap LEVEL activates level tool');
  eq(brushGroup.visible, true, 'amber leveling brush stays visible after touch tap on LEVEL button');
  eq(verdict.hidden, false, 'level verdict chip stays visible after touch tap on LEVEL button');

  // Tap MG slot then ROTATE on mobile -> placement ghost & verdict stay visible!
  const mgSlot = dom.document.querySelector('.invb-slot[data-id="mgturret"]');
  fire(dom.window, 'pointerdown', { pointerId: 2, pointerType: 'touch', target: mgSlot });
  fire(mgSlot, 'pointerdown', { pointerId: 2, pointerType: 'touch', target: mgSlot });
  fire(dom.window, 'pointerup', { pointerId: 2, pointerType: 'touch', target: mgSlot });
  const rotBtn = [...dom.document.querySelectorAll('.invb-touch-btn')].find(b => b.textContent === 'ROTATE');
  fire(dom.window, 'pointerdown', { pointerId: 3, pointerType: 'touch', target: rotBtn });
  fire(rotBtn, 'pointerdown', { pointerId: 3, pointerType: 'touch', target: rotBtn });
  fire(dom.window, 'pointerup', { pointerId: 3, pointerType: 'touch', target: rotBtn });
  tick();
  eq(mod.debugState().strategic.tool, 'build', 'tapping structure slot returns to build tool');
  eq(mod.debugState().rotation, 1, 'tapping ROTATE rotates blueprint');
  ok(ghostGroup.children.some(c => c.type === 'Group' && c.visible), 'placement ghost stays visible after tapping slot and ROTATE');
  eq(verdict.hidden, false, 'placement verdict stays visible after touch UI taps');

  // 1-tap place MG turret at screen center -> server echoes new row; must NOT pop an unclosable card!
  actions.length = 0;
  fire(dom.window, 'pointerdown', { pointerId: 4, pointerType: 'touch', clientX: 195, clientY: 422, target: canvas });
  fire(dom.window, 'pointerup', { pointerId: 4, pointerType: 'touch', clientX: 195, clientY: 422, target: canvas });
  const built = actions.find(a => a.startsWith('inv:build:mgturret:'));
  ok(!!built, `mobile 1-tap placed turret (${built})`);
  const [, , , bx, by, bz, bf] = built.split(':');
  structures = [['s1', 'mgturret', 1, Number(bx), Number(by), Number(bz), Number(bf), 700, 700, 0, 0, 0, 0, 0, 0]];
  tick();
  eq(mod.debugState().pinnedId, null, '1-tap build does not auto-pin new structure');
  eq(card.hidden, true, '1-tap build does not pop an unclosable hover card on mobile');

  // Tapping the existing turret pins the card WITH its close button, and HOLD SELL sends inv:sell!
  actions.length = 0;
  fire(dom.window, 'pointerdown', { pointerId: 5, pointerType: 'touch', clientX: 195, clientY: 422, target: canvas });
  fire(dom.window, 'pointerup', { pointerId: 5, pointerType: 'touch', clientX: 195, clientY: 422, target: canvas });
  tick();
  eq(mod.debugState().pinnedId, 's1', 'tapping existing turret pins it');
  eq(card.hidden, false, 'pinned structure card opens');
  eq(cardClose.hidden, false, 'pinned card shows × close button');

  const sellBtn = dom.document.querySelector('.invb-sell');
  fire(dom.window, 'pointerdown', { pointerId: 6, pointerType: 'touch', target: sellBtn });
  fire(sellBtn, 'pointerdown', { pointerId: 6, pointerType: 'touch', target: sellBtn });
  for (let i = 0; i < 16; i++) tick(0.05); // 800 ms > SELL_HOLD_MS (650 ms)
  fire(sellBtn, 'pointerup', { pointerId: 6, pointerType: 'touch', target: sellBtn });
  ok(actions.includes('inv:sell:s1'), `HOLD SELL on pinned card sends inv:sell:s1 (${actions.join(', ')})`);

  mod.dispose();
  if (origHtml) Object.defineProperty(FakeElement.prototype, 'innerHTML', origHtml);
  dom.restore();
}

// ---- 2c. Integrated walls-turrets inside Strategic Top-Down Build View --------------------------
{
  const dom = installFakeDom({ width: 1440 });
  const origHtml = Object.getOwnPropertyDescriptor(FakeElement.prototype, 'innerHTML');
  Object.defineProperty(FakeElement.prototype, 'innerHTML', {
    configurable: true,
    get() { return this._rawHtml ?? ''; },
    set(v) { this._rawHtml = String(v); if (v === '') this.replaceChildren(); },
  });
  const canvas = dom.document.createElement('canvas');
  canvas.getBoundingClientRect = () => ({ left: 0, top: 0, width: 1440, height: 900 });
  dom.document.body.appendChild(canvas);

  const GROUND = 12;
  const zone = { x0: 752, z0: 40, x1: 846, z1: 280 };
  const blocks = new Map();
  const bKey = (x, y, z) => `${x},${y},${z}`;
  const getBlock = (x, y, z) => {
    const v = blocks.get(bKey(x, y, z));
    if (v !== undefined) return v;
    return y < GROUND ? 3 : 0;
  };
  const solidAt = (x, y, z) => getBlock(x, y, z) > 0;
  let structures = [];
  let nextId = 1;
  const placeRow = (kind, x, y, z, facing) => {
    const def = BUILD_CATALOG[kind];
    const id = `w${nextId++}`;
    const row = [id, kind, 1, x, y, z, facing, def.hp, def.hp, 0, 0, 0, 0, 0, 0];
    for (const c of buildShape(kind, { x, y, z }, facing)) blocks.set(bKey(c.x, c.y, c.z), c.block || 3);
    structures = [...structures, row];
    return row;
  };

  const actions = [];
  const overlayBlocks = new Map();
  let buildModeFlag = false;
  const input = {
    canvas,
    usesTouchControls: () => false,
    setBuildMode: on => { buildModeFlag = !!on; },
    isBuildMode: () => buildModeFlag,
    consumePlaceRequest: () => false,
    consumeBuildToggle: () => null,
    consumeBuildRotate: () => false,
    consumeBuyMenuRequest: () => false,
    requestLock() {}, exit() {},
    _canReadGameplay: () => !overlayBlocks.get(OVERLAY_BLOCK_KEY),
    wheelActive: false, uiCaptured: false, isGrenadePouchOpen: () => false,
  };
  const camera = new THREE.PerspectiveCamera(75, 1440 / 900, 0.1, 400);
  camera.position.set(780, GROUND + 1.6, 160);
  const root = new THREE.Group();
  const ctx = {
    THREE, root, scene: { fog: { density: 0.01 } }, camera, input,
    renderer: { domElement: canvas },
    selfId: 'p1', self: { state: 'alive', hp: 100 },
    player: { alive: true, pos: { x: 780, y: GROUND, z: 160 }, shotYaw: -Math.PI / 2, shotPitch: -0.1 },
    players: [], units: { units: new Map() }, match: { phase: 'live' },
    get state() { return { phase: 'build', front: 1, supply: 9000, structures, calls: {}, belts: {} }; },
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
        setOverlayBlock(key, on) { overlayBlocks.set(key, !!on); },
        restoreGameplayFocus() {},
      },
      vehicleController: { active: false }, killcam: { active: false }, conquestHud: { bigMap: { open: false } },
    },
    cameraOverride: null,
    getBlock,
    groundAt: () => GROUND,
    worldview: {
      pickSolidRay(origin, dir, maxDist) {
        return raycastVoxels(solidAt, origin.x, origin.y, origin.z, dir.x, dir.y, dir.z, maxDist);
      },
    },
    act: raw => { actions.push(raw); return true; },
  };

  const projectToScreen = (wx, wy, wz) => {
    camera.updateMatrixWorld();
    const v = new THREE.Vector3(wx, wy, wz).project(camera);
    return { x: (v.x * 0.5 + 0.5) * 1440, y: (-v.y * 0.5 + 0.5) * 900 };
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
  fire(dom.window, 'keydown', { code: 'KeyB', target: dom.document.body });
  for (let i = 0; i < 16; i++) tick(0.05);
  eq(mod.debugState().strategic.active, true, 'integrated walls+turrets: strategic top-down active');

  // 1) Drag-build an L-corner wall from Strategic Top-Down View (allowCorner: true + seg.facing).
  actions.length = 0;
  const pStart = projectToScreen(800.5, GROUND, 160.5);
  fire(dom.window, 'pointerdown', { button: 0, clientX: pStart.x, clientY: pStart.y, pointerType: 'mouse', target: canvas });
  tick(0.05);
  const firstAction = actions.find(a => a.startsWith('inv:build:wall:'));
  ok(!!firstAction, `top-down drag start placed first wall (${firstAction})`);
  const [, , , fx0, fy0, fz0, ff0] = firstAction.split(':').map((v, i) => (i >= 3 ? Number(v) : v));
  const w1 = placeRow('wall', fx0, fy0, fz0, ff0);
  // Advance past PAINT_MS and drag perpendicular + forward to trigger an L-corner turn!
  const pTurn = projectToScreen(fx0 - 5.5, GROUND, fz0 + 6.5);
  fire(dom.window, 'pointermove', { clientX: pTurn.x, clientY: pTurn.y, pointerType: 'mouse', target: canvas });
  for (let i = 0; i < 8; i++) tick(0.05);
  fire(dom.window, 'pointerup', { button: 0, clientX: pTurn.x, clientY: pTurn.y, pointerType: 'mouse', target: canvas });
  tick(0.05);

  const builtWalls = actions.filter(a => a.startsWith('inv:build:wall:')).map(a => {
    const parts = a.split(':');
    return { x: Number(parts[3]), y: Number(parts[4]), z: Number(parts[5]), facing: Number(parts[6]) };
  });
  const turnedWall = builtWalls.find(w => (w.facing % 2) !== (ff0 % 2));
  ok(!!turnedWall, `top-down wall drag turns 90-degree corner with perpendicular facing (${JSON.stringify(builtWalls)})`);
  for (const w of builtWalls.slice(1)) placeRow('wall', w.x, w.y, w.z, w.facing);
  tick(0.05);

  // 2) Select MG Turret (Digit8), hover over the wall corner from top-down -> snaps cleanly onto wall top!
  actions.length = 0;
  fire(dom.window, 'keydown', { code: 'Digit8', target: dom.document.body });
  tick(0.05);
  eq(mod.debugState().kind, 'mgturret', 'selected mgturret in strategic top-down view');
  const wallTopY = fy0 + BUILD_CATALOG.wall.size[1];
  const cornerSpan = wallRunSpan('wall', { x: fx0, y: fy0, z: fz0 }, ff0);
  const pWallTop = projectToScreen(cornerSpan.x1 + 0.5, wallTopY - 0.05, cornerSpan.z1 + 0.5);
  fire(dom.window, 'pointermove', { clientX: pWallTop.x, clientY: pWallTop.y, pointerType: 'mouse', target: canvas });
  tick(0.05);
  const verdict = dom.document.querySelector('.invb-verdict');
  ok(verdict && !verdict.hidden && verdict.textContent.includes('ON WALL'), `top-down turret hover shows ON WALL verdict (${verdict?.textContent})`);
  fire(dom.window, 'pointerdown', { button: 0, clientX: pWallTop.x, clientY: pWallTop.y, pointerType: 'mouse', target: canvas });
  fire(dom.window, 'pointerup', { button: 0, clientX: pWallTop.x, clientY: pWallTop.y, pointerType: 'mouse', target: canvas });
  tick(0.05);

  const turretAction = actions.find(a => a.startsWith('inv:build:mgturret:'));
  ok(!!turretAction, `top-down click mounted mgturret onto wall (${turretAction})`);
  const [, , , tx, ty, tz, tf] = turretAction.split(':').map((v, i) => (i >= 3 ? Number(v) : v));
  eq(ty, wallTopY, `wall-mounted turret placed at wall top y=${wallTopY}`);
  const turretRow = placeRow('mgturret', tx, ty, tz, tf);
  tick(0.05);

  // 3) Switch back to wall and click the supporting wall carrying the turret -> pins card with combined name & sell refund!
  fire(dom.window, 'keydown', { code: 'Digit2', target: dom.document.body });
  tick(0.05);
  // Aim directly at a cell of w1 clear of the turret's footprint so hoverFocus selects w1 (not the turret).
  const w1SidePt = projectToScreen(cornerSpan.x0 + 0.5, wallTopY - 0.5, cornerSpan.z0 + 0.5);
  fire(dom.window, 'pointermove', { clientX: w1SidePt.x, clientY: w1SidePt.y, pointerType: 'mouse', target: canvas });
  tick(0.05);
  fire(dom.window, 'pointerdown', { button: 0, clientX: w1SidePt.x, clientY: w1SidePt.y, pointerType: 'mouse', target: canvas });
  fire(dom.window, 'pointerup', { button: 0, clientX: w1SidePt.x, clientY: w1SidePt.y, pointerType: 'mouse', target: canvas });
  tick(0.05);
  // Check whichever wall row owns the mounted turret (or if turret sits on both, w1 or turnedWall).
  const card = dom.document.querySelector('.invb-card');
  const cardName = dom.document.querySelector('.invb-card-head b')?.textContent ?? '';
  const sellText = dom.document.querySelector('.invb-sell span')?.textContent ?? '';
  const cardClose = dom.document.querySelector('.invb-card-close');
  // Find which supporting wall is pinned (could be w1 or if turret straddles corner, test pinning the one carrying it).
  if (!cardName.includes('+ 1 TURRET')) {
    // If turret sat solely on turnedWall, hover & pin turnedWall instead.
    const tSpan = wallRunSpan('wall', { x: turnedWall.x, y: turnedWall.y, z: turnedWall.z }, turnedWall.facing);
    const pTurnWall = projectToScreen(tSpan.x1 + 0.5, wallTopY - 0.5, tSpan.z1 + 0.5);
    fire(dom.window, 'pointermove', { clientX: pTurnWall.x, clientY: pTurnWall.y, pointerType: 'mouse', target: canvas });
    tick(0.05);
    fire(dom.window, 'pointerdown', { button: 0, clientX: pTurnWall.x, clientY: pTurnWall.y, pointerType: 'mouse', target: canvas });
    fire(dom.window, 'pointerup', { button: 0, clientX: pTurnWall.x, clientY: pTurnWall.y, pointerType: 'mouse', target: canvas });
    tick(0.05);
  }
  const finalCardName = dom.document.querySelector('.invb-card-head b')?.textContent ?? '';
  const finalSellText = dom.document.querySelector('.invb-sell span')?.textContent ?? '';
  const expectedCombinedRefund = refundOf(w1, 1) + refundOf(turretRow, 1);
  eq(card.hidden, false, 'supporting wall card visible when pinned in strategic view');
  eq(cardClose.hidden, false, 'pinned supporting wall card shows × close button');
  eq(finalCardName, 'WALL + 1 TURRET', `supporting wall card shows combined name (${finalCardName})`);
  ok(finalSellText.includes(`+${expectedCombinedRefund}`), `supporting wall card shows combined refund +${expectedCombinedRefund} (${finalSellText})`);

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

  // Far-range (>100m) L-corner wall + wall-mounted turret + combined sell refund in build phase!
  const cornerY = ground(buildX, southZ);
  const wA = act({ type: 'build', kind: 'wall', x: buildX, y: cornerY, z: southZ, facing: 0 });
  ok(wA.ok, `far-range corner wall A placed (${wA.reason})`);
  const spanA = wallRunSpan('wall', { x: buildX, y: cornerY, z: southZ }, 0);
  const cornerB = anchorForEnd('wall', 1, spanA.x1, spanA.z1 + 1, false);
  const wB = act({ type: 'build', kind: 'wall', x: cornerB.x, y: cornerY, z: cornerB.z, facing: 1 });
  ok(wB.ok, `far-range corner wall B placed flush at L-corner (${wB.reason})`);
  const wallTopY = cornerY + BUILD_CATALOG.wall.size[1];
  const mTurret = act({ type: 'build', kind: 'mgturret', x: spanA.x1, y: wallTopY, z: spanA.z1 + 1, facing: 0 });
  ok(mTurret.ok, `far-range wall-mounted mgturret placed on L-corner (${mTurret.reason})`);
  const placedTurret = policy.structures.list().find(item => item.kind === 'mgturret' && item.y === wallTopY);
  ok(!!placedTurret && placedTurret.wallMount, 'far-range turret marked wallMount on server');
  const wallBRec = policy.structures.list().find(item => item.kind === 'wall' && item.x === cornerB.x && item.z === cornerB.z);
  const wallARec = policy.structures.list().find(item => item.kind === 'wall' && item.x === buildX && item.z === southZ);
  const supBeforeSell = policy.economy.supply;
  const expectedRefund = policy.structures.refundFor(wallBRec) + policy.structures.refundFor(placedTurret);
  ok(act({ type: 'sell', id: wallBRec.id }).ok, 'far-range sell of corner wall supporting turret succeeds');
  eq(policy.structures.get(placedTurret.id), null, 'selling supporting corner wall also sells mounted turret');
  eq(policy.economy.supply, supBeforeSell + expectedRefund, 'selling supporting corner wall refunds wall + mounted turret');
  ok(act({ type: 'sell', id: wallARec.id }).ok, 'cleanup remaining far-range corner wall');

  // Far-range inv:level (>100m away) actually fills a dug crater in the front build zone during build phase!
  const craterX = buildX + 8, craterZ = southZ - 8, rimY = ground(craterX, craterZ);
  for (let dz = -3; dz <= 3; dz++) for (let dx = -3; dx <= 3; dx++) {
    if (Math.hypot(dx, dz) > 3) continue;
    for (let y = rimY + 2; y >= rimY - 3; y--) if (world.getBlock(craterX + dx, y, craterZ + dz)) world.setBlock(craterX + dx, y, craterZ + dz, 0);
  }
  ok(ground(craterX, craterZ) < rimY - 2, 'crater dug at far south end of front build zone');
  const lvl = act({ type: 'level', x: craterX, y: rimY, z: craterZ });
  ok(lvl.ok, `far-range strategic inv:level accepted in build phase (${lvl.reason})`);
  run(3000);
  eq(ground(craterX, craterZ), rimY, 'far-range strategic inv:level restores crater to pristine terrain');

  // Outside the front zone is still refused!
  eq(act({ type: 'build', kind: 'wall', x: zone.x0 - 10, y: ground(zone.x0 - 10, northZ), z: northZ, facing: 0 }).reason, 'zone', 'outside front zone still refused');

  // During assault, far build & level are strictly refused with reach!
  policy.waves.phase = 'assault';
  eq(act({ type: 'build', kind: 'wall', x: buildX, y: ground(buildX, southZ), z: southZ, facing: 0 }).reason, 'reach', 'assault enforces BUILD_REACH');
  eq(act({ type: 'level', x: buildX, y: ground(buildX, southZ), z: southZ }).reason, 'reach', 'assault enforces earthworks reach');
}

console.log(`strategic build view: ${checks} checks passed`);
process.exit(0);
