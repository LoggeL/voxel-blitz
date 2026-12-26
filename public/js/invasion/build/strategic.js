/**
 * Strategic Top-Down Build View for Invasion mode: overhead angled camera with smooth pan/zoom/rotate,
 * free cursor & touch raycast picking onto the world, quick earthworks/leveling brush visual, and
 * clean pointer-lock / overlay handoff back to first-person.
 *
 * Pure math helpers are exported at the top so Node tests can exercise camera poses, clamping,
 * zooming, orbiting, ray-plane intersection, and transition blending directly.
 */
import { displaySettings } from '../../ui/display-settings.js';
import { isTypingTarget } from '../../keybindings.js';
import { fwdFromAngles } from '../../util/look.js';

export const STRATEGIC_CONFIG = Object.freeze({
  minHeight: 20,
  maxHeight: 96,
  defaultHeight: 46,
  portraitHeight: 60,
  minPitch: -1.42,     // ~ -81 deg (steep overhead)
  maxPitch: -0.72,     // ~ -41 deg (angled tactical)
  defaultPitch: -1.02, // ~ -58.5 deg (tactical angled top-down)
  fov: 52,
  margin: 48,
  enterMs: 260,
  exitMs: 180,
  aimReach: 240,
  panSpeed: 1.05,
  boostScale: 1.75,
  zoomStep: 1.14,
  rotateStep: Math.PI / 4,
  earthRadius: 4.3,
});

export const OVERLAY_BLOCK_KEY = 'invasion-strategic-build';
const UI_SELECTOR = '.invb-bar, .invb-card, .invb-strat, .invb-touch, .invb-verdict, .invb-toast, .inv-ready, .inv-lines, .inv-hud button, .inv-x-encore, .xbf, .xb-gauge, .inv-codex, #scoreboard, #settings-overlay, .vb-touch-pause, #pause-btn';

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const easeOutCubic = t => 1 - (1 - clamp(t, 0, 1)) ** 3;
const shortestAngleDelta = (from, to) => Math.atan2(Math.sin(to - from), Math.cos(to - from));

/**
 * Default top-down yaw facing from the defense line's command post toward enemy spawns
 * so the incoming threat sits at the top of the screen. Snaps to cardinal axes when close.
 */
export function defaultStrategicYaw(line) {
  const post = line?.post;
  const spawns = line?.spawns;
  if (!post || !Array.isArray(spawns) || !spawns.length) return -Math.PI / 2;
  let sx = 0, sz = 0;
  for (const s of spawns) {
    sx += s.x + (s.w ?? 0) * 0.5;
    sz += s.z + (s.d ?? 0) * 0.5;
  }
  const dx = sx / spawns.length - post.x;
  const dz = sz / spawns.length - post.z;
  if (Math.hypot(dx, dz) < 1) return -Math.PI / 2;
  const raw = Math.atan2(-dx, -dz);
  const cardinal = Math.round(raw / (Math.PI / 2)) * (Math.PI / 2);
  return Math.abs(shortestAngleDelta(raw, cardinal)) < 0.35 ? cardinal : raw;
}

/** Allowed focus rectangle around `zone`, bounded by `mapSize` ({ sx, sz }). */
export function strategicBounds(zone, mapSize, margin = STRATEGIC_CONFIG.margin) {
  const sx = mapSize?.sx ?? 1024, sz = mapSize?.sz ?? 320;
  const minX = 4, maxX = Math.max(minX, sx - 4);
  const minZ = 4, maxZ = Math.max(minZ, sz - 4);
  if (!zone) return { x0: minX, x1: maxX, z0: minZ, z1: maxZ };
  return {
    x0: clamp(zone.x0 - margin, minX, maxX),
    x1: clamp(zone.x1 + margin, minX, maxX),
    z0: clamp(zone.z0 - margin, minZ, maxZ),
    z1: clamp(zone.z1 + margin, minZ, maxZ),
  };
}

/** Clamp `focus` { x, y, z } into `bounds`. Mutates and returns `focus`. */
export function clampStrategicFocus(focus, bounds) {
  if (!bounds) return focus;
  focus.x = clamp(focus.x, bounds.x0, bounds.x1);
  focus.z = clamp(focus.z, bounds.z0, bounds.z1);
  return focus;
}

/** Initial strategic focus: player position pulled into the front build zone if far outside. */
export function initialStrategicFocus(playerPos, line, groundAt) {
  const zone = line?.buildZone ?? null;
  const fallback = line?.post ?? { x: 0, y: 10, z: 0 };
  let x = Number.isFinite(playerPos?.x) ? playerPos.x : fallback.x;
  let z = Number.isFinite(playerPos?.z) ? playerPos.z : fallback.z;
  if (zone) {
    // Keep the player in frame when near the front line, else frame the zone center.
    const margin = 20;
    if (x < zone.x0 - margin || x > zone.x1 + margin || z < zone.z0 - margin || z > zone.z1 + margin) {
      x = (zone.x0 + zone.x1) * 0.5;
      z = (zone.z0 + zone.z1) * 0.5;
    } else {
      // Nudge gently toward the zone interior so more buildable ground fills the screen.
      x = clamp(x + (zone.x0 + zone.x1) * 0.5 * 0.18 - x * 0.18, zone.x0, zone.x1);
      z = clamp(z, zone.z0, zone.z1);
    }
  }
  const refY = Number.isFinite(playerPos?.y) ? playerPos.y : (fallback.y ?? 10);
  const y = typeof groundAt === 'function' ? groundAt(x, refY + 24, z) : refY;
  return { x, y, z };
}

/** Horizontal basis vectors on the ground plane for `yaw` (canonical look convention). */
export function strategicBasis(yaw) {
  const sin = Math.sin(yaw), cos = Math.cos(yaw);
  return {
    forward: { x: -sin, z: -cos },
    right: { x: cos, z: -sin },
  };
}

/** World camera pose { x, y, z, yaw, pitch, fov, distance } looking at `state.focus`. */
export function strategicCameraPose(state) {
  const pitch = clamp(state.pitch, STRATEGIC_CONFIG.minPitch, STRATEGIC_CONFIG.maxPitch);
  const height = clamp(state.height, STRATEGIC_CONFIG.minHeight, STRATEGIC_CONFIG.maxHeight);
  const fwd = fwdFromAngles(state.yaw, pitch);
  const distance = height / Math.max(0.15, -fwd.y);
  return {
    x: state.focus.x - fwd.x * distance,
    y: state.focus.y + height,
    z: state.focus.z - fwd.z * distance,
    yaw: state.yaw,
    pitch,
    fov: state.fov ?? STRATEGIC_CONFIG.fov,
    distance,
  };
}

/** Pan camera focus in camera-relative screen directions (`right` +1 = east/right, `forward` +1 = up/screen-top). */
export function applyStrategicPan(state, right, forward, dt, boost = false, bounds = null) {
  const mag = Math.hypot(right, forward);
  if (!(mag > 0) || !(dt > 0)) return state.focus;
  const nx = right / Math.max(1, mag), nz = forward / Math.max(1, mag);
  const basis = strategicBasis(state.yaw);
  const speed = state.height * STRATEGIC_CONFIG.panSpeed * (boost ? STRATEGIC_CONFIG.boostScale : 1) * dt;
  state.focus.x += (basis.right.x * nx + basis.forward.x * nz) * speed;
  state.focus.z += (basis.right.z * nx + basis.forward.z * nz) * speed;
  return clampStrategicFocus(state.focus, bounds);
}

/** Zoom camera height by `steps` (+ = zoom out, - = zoom in), optionally pulling focus toward `anchorWorld`. */
export function applyStrategicZoom(state, steps, anchorWorld = null, bounds = null) {
  if (!Number.isFinite(steps) || steps === 0) return state.height;
  const prev = state.height;
  const next = clamp(prev * (STRATEGIC_CONFIG.zoomStep ** steps), STRATEGIC_CONFIG.minHeight, STRATEGIC_CONFIG.maxHeight);
  state.height = next;
  if (anchorWorld && prev > 0 && Math.abs(next - prev) > 1e-4) {
    // Pull toward cursor when zooming in so the target stays beneath the pointer.
    const ratio = clamp(1 - next / prev, -0.35, 0.45);
    if (ratio > 0) {
      state.focus.x += (anchorWorld.x - state.focus.x) * ratio;
      state.focus.z += (anchorWorld.z - state.focus.z) * ratio;
      clampStrategicFocus(state.focus, bounds);
    }
  }
  return next;
}

/** Orbit yaw & tilt pitch cleanly. */
export function applyStrategicOrbit(state, dYaw, dPitch = 0) {
  if (Number.isFinite(dYaw)) state.yaw += dYaw;
  if (Number.isFinite(dPitch)) state.pitch = clamp(state.pitch + dPitch, STRATEGIC_CONFIG.minPitch, STRATEGIC_CONFIG.maxPitch);
}

/** Intersect ray `(origin, dir)` with horizontal plane `y = planeY`, or null if parallel/behind. */
export function rayPlaneY(origin, dir, planeY) {
  if (!origin || !dir || Math.abs(dir.y) < 1e-5) return null;
  const t = (planeY - origin.y) / dir.y;
  if (!(t > 0) || !Number.isFinite(t)) return null;
  return { x: origin.x + dir.x * t, y: planeY, z: origin.z + dir.z * t, t };
}

/** Blend two camera poses `{ x, y, z, fov }` with cubic ease-out (`alpha` in 0..1). */
export function blendPoseScalar(from, to, alpha) {
  const k = easeOutCubic(alpha);
  return {
    x: from.x + (to.x - from.x) * k,
    y: from.y + (to.y - from.y) * k,
    z: from.z + (to.z - from.z) * k,
    fov: from.fov + (to.fov - from.fov) * k,
    k,
  };
}

/** Unproject screen point `(clientX, clientY)` relative to `rect` through `camera` into `{ origin, dir }`. */
export function screenToWorldRay(THREE, camera, clientX, clientY, rect, raycaster = null) {
  if (!camera || !rect || !(rect.width > 0) || !(rect.height > 0)) return null;
  const ndcX = ((clientX - rect.left) / rect.width) * 2 - 1;
  const ndcY = -((clientY - rect.top) / rect.height) * 2 + 1;
  const rc = raycaster ?? new THREE.Raycaster();
  rc.setFromCamera({ x: ndcX, y: ndcY }, camera);
  const { origin, direction } = rc.ray;
  return {
    origin: { x: origin.x, y: origin.y, z: origin.z },
    dir: { x: direction.x, y: direction.y, z: direction.z },
  };
}

/**
 * Live Strategic Top-Down Build View controller.
 *
 * callbacks:
 *   onPrimaryDown(x, y)     left-click on 3D world (place or start level brush)
 *   onPrimaryUp()           left mouse released
 *   onSecondaryClick()      short right-click without drag
 *   onTouchTap(x, y)        short 1-finger tap on 3D world
 *   onToggleView()          requested switch to first-person build view (e.g. C key)
 *   onExit()                requested closing build mode
 */
export function createStrategicController(ctx, callbacks = {}) {
  const THREE = ctx.THREE;
  const input = ctx.input;
  const touch = !!input?.usesTouchControls?.();
  const raycaster = new THREE.Raycaster();
  const tmpEuler = new THREE.Euler(0, 0, 0, 'YXZ');
  const tmpQuatA = new THREE.Quaternion();
  const tmpQuatB = new THREE.Quaternion();

  // --- 3D strategic world overlays (owned here so ghost.js stays untouched) ---
  const group = new THREE.Group();
  group.name = 'invasion-strategic-overlays';
  group.visible = false;
  ctx.root.add(group);
  const owned = [];
  const own = res => { owned.push(res); return res; };

  const fillMat = (color, opacity) => own(new THREE.MeshBasicMaterial({
    color, transparent: true, opacity, depthWrite: false, depthTest: false, side: THREE.DoubleSide, fog: false, toneMapped: false,
  }));

  // 1) Level ground ("begradigen") brush disc + glowing voxel grid + crisp ring + pulse wave.
  const brushGroup = new THREE.Group();
  brushGroup.visible = false;
  const discGeo = own(new THREE.CircleGeometry(1, 56));
  discGeo.rotateX(-Math.PI / 2);
  const ringGeo = own(new THREE.RingGeometry(0.91, 1, 56));
  ringGeo.rotateX(-Math.PI / 2);
  const brushFillMat = fillMat(0xffa53a, 0.16);
  const brushRingMat = fillMat(0xffc864, 0.94);
  const brushGridMat = own(new THREE.LineBasicMaterial({
    color: 0xffd06e, transparent: true, opacity: 0.58, depthWrite: false, depthTest: false, fog: false, toneMapped: false,
  }));
  // 1-metre voxel grid clipped to the circular earthworks radius so the flatten area reads cleanly.
  const gridVerts = [];
  const r = STRATEGIC_CONFIG.earthRadius;
  for (let i = -4; i <= 4; i++) {
    const span = Math.sqrt(Math.max(0, r * r - i * i));
    if (span < 0.25) continue;
    gridVerts.push((i - 0.5) / r, 0.01, -span / r, (i - 0.5) / r, 0.01, span / r);
    gridVerts.push(-span / r, 0.01, (i - 0.5) / r, span / r, 0.01, (i - 0.5) / r);
  }
  const gridGeo = own(new THREE.BufferGeometry());
  gridGeo.setAttribute('position', new THREE.Float32BufferAttribute(gridVerts, 3));
  const brushGrid = new THREE.LineSegments(gridGeo, brushGridMat);
  const brushDisc = new THREE.Mesh(discGeo, brushFillMat);
  const brushRing = new THREE.Mesh(ringGeo, brushRingMat);
  const brushCenter = new THREE.Mesh(own(new THREE.CircleGeometry(0.32, 24)).rotateX(-Math.PI / 2), brushRingMat);
  brushDisc.renderOrder = brushGrid.renderOrder = brushRing.renderOrder = brushCenter.renderOrder = 11;
  brushGroup.add(brushDisc, brushGrid, brushRing, brushCenter);
  brushGroup.scale.set(STRATEGIC_CONFIG.earthRadius, 1, STRATEGIC_CONFIG.earthRadius);
  brushCenter.scale.set(1 / STRATEGIC_CONFIG.earthRadius, 1, 1 / STRATEGIC_CONFIG.earthRadius);
  group.add(brushGroup);

  // Expanding ripple ring on each sent level order.
  const pulseMat = fillMat(0x49e39a, 0.85);
  const pulseRing = new THREE.Mesh(ringGeo, pulseMat);
  pulseRing.renderOrder = 12;
  pulseRing.visible = false;
  group.add(pulseRing);
  let pulseElapsed = Infinity;
  const pulsePos = { x: 0, y: 0, z: 0 };

  // 2) Player position marker (replaces hidden headless first-person body).
  const markerGroup = new THREE.Group();
  const markerRingMat = fillMat(0x4cc4ff, 0.9);
  const markerFillMat = fillMat(0x4cc4ff, 0.24);
  const markerDisc = new THREE.Mesh(discGeo, markerFillMat);
  const markerRing = new THREE.Mesh(ringGeo, markerRingMat);
  markerDisc.scale.set(1.15, 1, 1.15);
  markerRing.scale.set(1.25, 1, 1.25);
  const chevShape = new THREE.Shape();
  chevShape.moveTo(0, -1.75); chevShape.lineTo(0.85, -0.55); chevShape.lineTo(0, -0.9); chevShape.lineTo(-0.85, -0.55); chevShape.closePath();
  const chevGeo = own(new THREE.ShapeGeometry(chevShape));
  chevGeo.rotateX(-Math.PI / 2);
  const markerArrow = new THREE.Mesh(chevGeo, markerRingMat);
  markerDisc.renderOrder = markerRing.renderOrder = markerArrow.renderOrder = 10;
  markerGroup.add(markerDisc, markerRing, markerArrow);
  group.add(markerGroup);

  // --- controller state -------------------------------------------------------
  let active = false;
  let tool = 'build'; // 'build' | 'level'
  let savedFog = null;
  let savedFov = null;
  let transition = null; // { dir: 'in' | 'out', startedAt, durationMs, from: { x, y, z, quat, fov }, onDone? }
  const target = { focus: { x: 0, y: 10, z: 0 }, height: STRATEGIC_CONFIG.defaultHeight, yaw: -Math.PI / 2, pitch: STRATEGIC_CONFIG.defaultPitch, fov: STRATEGIC_CONFIG.fov };
  const current = { focus: { x: 0, y: 10, z: 0 }, height: STRATEGIC_CONFIG.defaultHeight, yaw: -Math.PI / 2, pitch: STRATEGIC_CONFIG.defaultPitch, fov: STRATEGIC_CONFIG.fov };
  const panKeys = { up: false, down: false, left: false, right: false, boost: false };
  const cursor = { x: 0, y: 0, hasPoint: false, overUi: false };

  // Pointer drag tracking (desktop + multi-touch).
  let rmbDrag = null;    // { kind: 'pan' | 'orbit', startX, startY, lastX, lastY, moved, anchorWorld }
  let mmbDrag = null;    // { lastX, lastY }
  let lmbActive = false;
  const touches = new Map(); // pointerId -> { x, y, startX, startY, startAt, moved, anchorWorld }
  let pinch = null;      // { dist, midX, midY, angle }

  const frontLine = () => ctx.mapMeta?.invasion?.lines?.find(l => l.n === ctx.state?.front) ?? null;
  const bounds = () => strategicBounds(frontLine()?.buildZone ?? null, ctx.mapMeta?.dimensions ?? ctx.mapMeta?.size ?? null);
  const isUiTarget = el => !!(el && typeof el.closest === 'function' && el.closest(UI_SELECTOR));
  const canvasRect = () => {
    const canvas = input?.canvas ?? ctx.renderer?.domElement;
    if (canvas?.getBoundingClientRect) {
      const r = canvas.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) return r;
    }
    return { left: 0, top: 0, width: window.innerWidth || 1, height: window.innerHeight || 1 };
  };

  function resetDrags() {
    rmbDrag = null;
    mmbDrag = null;
    lmbActive = false;
    touches.clear();
    pinch = null;
    panKeys.up = panKeys.down = panKeys.left = panKeys.right = panKeys.boost = false;
  }

  function setOverlay(on) {
    const session = ctx.app?.session;
    if (typeof session?.setOverlayBlock === 'function') session.setOverlayBlock(OVERLAY_BLOCK_KEY, !!on);
  }

  function captureCameraSnapshot() {
    const cam = ctx.camera;
    if (!cam) return null;
    return {
      x: cam.position.x,
      y: cam.position.y,
      z: cam.position.z,
      quat: cam.quaternion.clone(),
      fov: cam.fov || 75,
    };
  }

  function restoreCameraAndFog() {
    if (ctx.cameraOverride === cameraOverride) ctx.cameraOverride = null;
    if (savedFog !== null && ctx.scene?.fog) ctx.scene.fog.density = savedFog;
    savedFog = null;
    if (ctx.camera && Number.isFinite(savedFov) && ctx.camera.fov !== savedFov) {
      ctx.camera.fov = savedFov;
      ctx.camera.updateProjectionMatrix();
    }
    savedFov = null;
  }

  function open({ immediate = false } = {}) {
    if (active) return true;
    const line = frontLine();
    const portrait = (window.innerHeight || 0) > (window.innerWidth || 0);
    const focus = initialStrategicFocus(ctx.player?.pos, line, ctx.groundAt);
    const yaw = defaultStrategicYaw(line);
    const height = portrait ? STRATEGIC_CONFIG.portraitHeight : STRATEGIC_CONFIG.defaultHeight;
    Object.assign(target.focus, focus);
    target.height = height;
    target.yaw = yaw;
    target.pitch = STRATEGIC_CONFIG.defaultPitch;
    Object.assign(current.focus, focus);
    current.height = height;
    current.yaw = yaw;
    current.pitch = STRATEGIC_CONFIG.defaultPitch;

    if (savedFov === null) savedFov = ctx.camera?.fov ?? 75;
    if (savedFog === null) savedFog = Number.isFinite(ctx.scene?.fog?.density) ? ctx.scene.fog.density : null;
    const from = captureCameraSnapshot();
    const duration = immediate || displaySettings().reducedMotion ? 0 : STRATEGIC_CONFIG.enterMs;
    transition = from && duration > 0 ? { dir: 'in', elapsed: 0, durationMs: duration, from } : null;

    active = true;
    tool = 'build';
    resetDrags();
    const rect = canvasRect();
    cursor.x = rect.left + rect.width * 0.5;
    cursor.y = rect.top + rect.height * 0.5;
    cursor.hasPoint = false;
    cursor.overUi = false;

    group.visible = true;
    document.body.classList.add('invb-strategic');
    setOverlay(true);
    ctx.cameraOverride = cameraOverride;
    attachListeners();
    return true;
  }

  function close({ immediate = false, relock = false } = {}) {
    if (!active && !transition) return;
    const wasActive = active;
    active = false;
    tool = 'build';
    resetDrags();
    detachListeners();
    group.visible = false;
    brushGroup.visible = false;
    pulseRing.visible = false;
    document.body.classList.remove('invb-strategic');
    setOverlay(false);

    if (relock && !touch) {
      try {
        const session = ctx.app?.session;
        if (typeof session?.restoreGameplayFocus === 'function') session.restoreGameplayFocus();
        else input?.requestLock?.();
      } catch (_) {}
    }

    const from = wasActive && !immediate && !displaySettings().reducedMotion ? captureCameraSnapshot() : null;
    if (from && STRATEGIC_CONFIG.exitMs > 0) {
      transition = { dir: 'out', elapsed: 0, durationMs: STRATEGIC_CONFIG.exitMs, from };
      ctx.cameraOverride = cameraOverride;
    } else {
      transition = null;
      restoreCameraAndFog();
    }
  }

  function setTool(next) {
    if (next !== 'build' && next !== 'level') return;
    tool = next;
  }

  function recenter() {
    const line = frontLine();
    const focus = initialStrategicFocus(ctx.player?.pos, line, ctx.groundAt);
    Object.assign(target.focus, focus);
    target.yaw = defaultStrategicYaw(line);
    target.pitch = STRATEGIC_CONFIG.defaultPitch;
    target.height = (window.innerHeight || 0) > (window.innerWidth || 0) ? STRATEGIC_CONFIG.portraitHeight : STRATEGIC_CONFIG.defaultHeight;
  }

  function zoomBy(steps, anchorWorld = null) {
    applyStrategicZoom(target, steps, anchorWorld, bounds());
  }

  function rotateBy(rad) {
    applyStrategicOrbit(target, rad, 0);
  }

  function worldPointAtScreen(clientX, clientY) {
    if (!ctx.camera) return null;
    ctx.camera.updateMatrixWorld();
    const ray = screenToWorldRay(THREE, ctx.camera, clientX, clientY, canvasRect(), raycaster);
    if (!ray) return null;
    return rayPlaneY(ray.origin, ray.dir, current.focus.y);
  }

  /** Current pick ray `{ origin, dir, maxDist, viewYaw, fallbackY, cursor }` for build/level/inspect. */
  function pickRay(camera) {
    const cam = camera ?? ctx.camera;
    if (!cam) return null;
    cam.updateMatrixWorld();
    const rect = canvasRect();
    const px = cursor.hasPoint ? cursor.x : rect.left + rect.width * 0.5;
    const py = cursor.hasPoint ? cursor.y : rect.top + rect.height * 0.5;
    const ray = screenToWorldRay(THREE, cam, px, py, rect, raycaster);
    if (!ray) return null;
    return {
      origin: ray.origin,
      dir: ray.dir,
      maxDist: STRATEGIC_CONFIG.aimReach,
      viewYaw: current.yaw,
      fallbackY: current.focus.y,
      overUi: cursor.overUi,
      draggingCamera: !!(rmbDrag?.moved || mmbDrag || touches.size > 1 || (touches.size === 1 && [...touches.values()][0].moved)),
    };
  }

  function showEarthBrush(spot, valid = true) {
    const show = active && tool === 'level' && !!spot && !cursor.overUi;
    brushGroup.visible = show;
    if (!show) return;
    const y = ctx.groundAt ? ctx.groundAt(spot.x + 0.5, spot.y + 4, spot.z + 0.5) : spot.y;
    brushGroup.position.set(spot.x + 0.5, y + 0.16, spot.z + 0.5);
    const fillHex = valid ? 0xffa53a : 0xff4f43;
    const ringHex = valid ? 0xffd06e : 0xff5d4f;
    brushFillMat.color.setHex(fillHex);
    brushRingMat.color.setHex(ringHex);
    brushGridMat.color.setHex(ringHex);
  }

  function pulseEarth(spot) {
    if (!spot || !active) return;
    pulsePos.x = spot.x + 0.5;
    pulsePos.y = (ctx.groundAt ? ctx.groundAt(spot.x + 0.5, spot.y + 4, spot.z + 0.5) : spot.y) + 0.2;
    pulsePos.z = spot.z + 0.5;
    pulseElapsed = 0;
    pulseRing.visible = true;
  }

  // --- camera override --------------------------------------------------------
  function cameraOverride(cam, dt) {
    const stepDt = clamp(Number(dt) || 0.016, 0, 0.1);

    if (!active && transition?.dir === 'out') {
      transition.elapsed += stepDt * 1000;
      const alpha = transition.elapsed / transition.durationMs;
      if (alpha >= 1) {
        transition = null;
        restoreCameraAndFog();
        return false;
      }
      // `cam` already holds the infantry first-person pose for this frame: blend from strategic pose into it.
      const to = { x: cam.position.x, y: cam.position.y, z: cam.position.z, fov: cam.fov || savedFov };
      tmpQuatB.copy(cam.quaternion);
      const b = blendPoseScalar(transition.from, to, alpha);
      cam.position.set(b.x, b.y, b.z);
      cam.quaternion.copy(transition.from.quat).slerp(tmpQuatB, b.k);
      if (cam.fov !== b.fov) { cam.fov = b.fov; cam.updateProjectionMatrix(); }
      if (ctx.scene?.fog && savedFog !== null) ctx.scene.fog.density = savedFog * (0.35 + 0.65 * b.k);
      return true;
    }

    if (!active) {
      restoreCameraAndFog();
      return false;
    }

    // Keyboard & gamepad camera panning.
    let panR = (panKeys.right ? 1 : 0) - (panKeys.left ? 1 : 0);
    let panF = (panKeys.up ? 1 : 0) - (panKeys.down ? 1 : 0);
    const padMove = input?._padMove;
    if (padMove && (Math.abs(padMove.x) > 0.12 || Math.abs(padMove.y) > 0.12)) {
      panR += padMove.x;
      panF += -padMove.y;
    }
    if (panR || panF) applyStrategicPan(target, panR, panF, stepDt, panKeys.boost, bounds());

    // Keep target focus Y glued smoothly to the terrain under it.
    if (typeof ctx.groundAt === 'function') {
      target.focus.y = ctx.groundAt(target.focus.x, target.focus.y + 24, target.focus.z);
    }
    clampStrategicFocus(target.focus, bounds());

    // Smooth exponential damping for silky pan, zoom, and rotation.
    const smooth = displaySettings().reducedMotion ? 1 : 1 - Math.exp(-stepDt * 15);
    current.focus.x += (target.focus.x - current.focus.x) * smooth;
    current.focus.y += (target.focus.y - current.focus.y) * smooth;
    current.focus.z += (target.focus.z - current.focus.z) * smooth;
    current.height += (target.height - current.height) * smooth;
    current.yaw += shortestAngleDelta(current.yaw, target.yaw) * smooth;
    current.pitch += (target.pitch - current.pitch) * smooth;

    const pose = strategicCameraPose(current);
    tmpEuler.set(pose.pitch, pose.yaw, 0, 'YXZ');
    tmpQuatB.setFromEuler(tmpEuler);

    if (transition?.dir === 'in') {
      transition.elapsed += stepDt * 1000;
      const alpha = transition.elapsed / transition.durationMs;
      if (alpha >= 1) {
        transition = null;
        cam.position.set(pose.x, pose.y, pose.z);
        cam.quaternion.copy(tmpQuatB);
        if (cam.fov !== pose.fov) { cam.fov = pose.fov; cam.updateProjectionMatrix(); }
      } else {
        const b = blendPoseScalar(transition.from, pose, alpha);
        cam.position.set(b.x, b.y, b.z);
        cam.quaternion.copy(transition.from.quat).slerp(tmpQuatB, b.k);
        if (cam.fov !== b.fov) { cam.fov = b.fov; cam.updateProjectionMatrix(); }
      }
    } else {
      cam.position.set(pose.x, pose.y, pose.z);
      cam.quaternion.copy(tmpQuatB);
      if (cam.fov !== pose.fov) { cam.fov = pose.fov; cam.updateProjectionMatrix(); }
    }

    if (ctx.scene?.fog && savedFog !== null) ctx.scene.fog.density = savedFog * 0.35;

    // Update tactical player position marker & earthworks ripple pulse.
    const me = ctx.player?.pos;
    if (me && Number.isFinite(me.x)) {
      markerGroup.visible = true;
      const py = ctx.groundAt ? ctx.groundAt(me.x, me.y + 3, me.z) : me.y;
      markerGroup.position.set(me.x, py + 0.14, me.z);
      markerGroup.rotation.y = ctx.player.shotYaw ?? 0;
    } else {
      markerGroup.visible = false;
    }

    if (pulseRing.visible) {
      pulseElapsed += stepDt * 1000;
      const age = pulseElapsed / 480;
      if (age >= 1) pulseRing.visible = false;
      else {
        const radius = STRATEGIC_CONFIG.earthRadius * (0.4 + 0.72 * easeOutCubic(age));
        pulseRing.position.set(pulsePos.x, pulsePos.y, pulsePos.z);
        pulseRing.scale.set(radius, 1, radius);
        pulseMat.opacity = 0.85 * (1 - age);
      }
    }
    return true;
  }

  // --- DOM listeners (attached ONLY while active) -----------------------------
  let listening = false;

  function onKeyDown(e) {
    if (!active || isTypingTarget(e.target)) return;
    switch (e.code) {
      case 'KeyW': case 'ArrowUp': panKeys.up = true; e.preventDefault(); e.stopImmediatePropagation(); break;
      case 'KeyS': case 'ArrowDown': panKeys.down = true; e.preventDefault(); e.stopImmediatePropagation(); break;
      case 'KeyA': case 'ArrowLeft': panKeys.left = true; e.preventDefault(); e.stopImmediatePropagation(); break;
      case 'KeyD': case 'ArrowRight': panKeys.right = true; e.preventDefault(); e.stopImmediatePropagation(); break;
      case 'ShiftLeft': case 'ShiftRight': panKeys.boost = true; break;
      case 'Space': case 'Home':
        if (!e.repeat) { recenter(); e.preventDefault(); e.stopImmediatePropagation(); }
        break;
      case 'BracketLeft':
        if (!e.repeat) { rotateBy(STRATEGIC_CONFIG.rotateStep); e.preventDefault(); e.stopImmediatePropagation(); }
        break;
      case 'BracketRight':
        if (!e.repeat) { rotateBy(-STRATEGIC_CONFIG.rotateStep); e.preventDefault(); e.stopImmediatePropagation(); }
        break;
      case 'Equal': case 'NumpadAdd':
        zoomBy(-1); e.preventDefault(); e.stopImmediatePropagation();
        break;
      case 'Minus': case 'NumpadSubtract':
        zoomBy(1); e.preventDefault(); e.stopImmediatePropagation();
        break;
      default: break;
    }
  }

  function onKeyUp(e) {
    switch (e.code) {
      case 'KeyW': case 'ArrowUp': panKeys.up = false; break;
      case 'KeyS': case 'ArrowDown': panKeys.down = false; break;
      case 'KeyA': case 'ArrowLeft': panKeys.left = false; break;
      case 'KeyD': case 'ArrowRight': panKeys.right = false; break;
      case 'ShiftLeft': case 'ShiftRight': panKeys.boost = false; break;
      default: break;
    }
  }

  function onPointerDown(e) {
    if (!active) return;
    if (isUiTarget(e.target)) {
      // Touchscreens have no hover move back onto the canvas: never latch overUi across UI taps.
      if (e.pointerType !== 'touch') cursor.overUi = true;
      return;
    }
    cursor.x = e.clientX;
    cursor.y = e.clientY;
    cursor.hasPoint = true;
    cursor.overUi = false;

    if (e.pointerType === 'touch') {
      e.preventDefault();
      touches.set(e.pointerId, {
        x: e.clientX, y: e.clientY, startX: e.clientX, startY: e.clientY,
        startAt: performance.now(), moved: false,
        anchorWorld: worldPointAtScreen(e.clientX, e.clientY),
      });
      if (touches.size === 2) {
        const [a, b] = [...touches.values()];
        pinch = {
          dist: Math.max(10, Math.hypot(b.x - a.x, b.y - a.y)),
          midX: (a.x + b.x) * 0.5, midY: (a.y + b.y) * 0.5,
          angle: Math.atan2(b.y - a.y, b.x - a.x),
        };
      }
      return;
    }

    if (e.button === 1 || (e.button === 0 && e.altKey)) {
      e.preventDefault();
      mmbDrag = { lastX: e.clientX, lastY: e.clientY };
    } else if (e.button === 2) {
      e.preventDefault();
      rmbDrag = {
        kind: e.shiftKey ? 'orbit' : 'pan',
        startX: e.clientX, startY: e.clientY, lastX: e.clientX, lastY: e.clientY,
        moved: false, anchorWorld: worldPointAtScreen(e.clientX, e.clientY),
      };
    } else if (e.button === 0) {
      e.preventDefault();
      lmbActive = true;
      callbacks.onPrimaryDown?.(e.clientX, e.clientY);
    }
  }

  function onPointerMove(e) {
    if (!active) return;
    if (e.pointerType === 'touch') {
      const rec = touches.get(e.pointerId);
      if (!rec) return;
      e.preventDefault();
      const prevX = rec.x, prevY = rec.y;
      rec.x = e.clientX; rec.y = e.clientY;
      if (Math.hypot(rec.x - rec.startX, rec.y - rec.startY) > 10) rec.moved = true;

      if (touches.size === 2 && pinch) {
        const [a, b] = [...touches.values()];
        a.moved = b.moved = true;
        const dist = Math.max(10, Math.hypot(b.x - a.x, b.y - a.y));
        const midX = (a.x + b.x) * 0.5, midY = (a.y + b.y) * 0.5;
        const angle = Math.atan2(b.y - a.y, b.x - a.x);
        const zoomSteps = Math.log(pinch.dist / dist) / Math.log(STRATEGIC_CONFIG.zoomStep);
        if (Math.abs(zoomSteps) > 0.01) zoomBy(zoomSteps, worldPointAtScreen(midX, midY));
        const dAngle = shortestAngleDelta(pinch.angle, angle);
        if (Math.abs(dAngle) > 0.002) rotateBy(-dAngle);
        const prevWorld = worldPointAtScreen(pinch.midX, pinch.midY);
        const nextWorld = worldPointAtScreen(midX, midY);
        if (prevWorld && nextWorld) {
          target.focus.x += prevWorld.x - nextWorld.x;
          target.focus.z += prevWorld.z - nextWorld.z;
          clampStrategicFocus(target.focus, bounds());
        }
        pinch = { dist, midX, midY, angle };
      } else if (touches.size === 1 && rec.moved) {
        const prevWorld = worldPointAtScreen(prevX, prevY);
        const nextWorld = worldPointAtScreen(rec.x, rec.y);
        if (prevWorld && nextWorld) {
          target.focus.x += prevWorld.x - nextWorld.x;
          target.focus.z += prevWorld.z - nextWorld.z;
          clampStrategicFocus(target.focus, bounds());
        }
      }
      return;
    }

    cursor.x = e.clientX;
    cursor.y = e.clientY;
    cursor.hasPoint = true;
    cursor.overUi = isUiTarget(e.target);

    if (mmbDrag) {
      const dx = e.clientX - mmbDrag.lastX, dy = e.clientY - mmbDrag.lastY;
      mmbDrag.lastX = e.clientX; mmbDrag.lastY = e.clientY;
      applyStrategicOrbit(target, -dx * 0.0065, -dy * 0.0045);
      return;
    }
    if (rmbDrag) {
      const dx = e.clientX - rmbDrag.lastX, dy = e.clientY - rmbDrag.lastY;
      if (Math.hypot(e.clientX - rmbDrag.startX, e.clientY - rmbDrag.startY) > 6) rmbDrag.moved = true;
      if (rmbDrag.kind === 'orbit') {
        applyStrategicOrbit(target, -dx * 0.0065, -dy * 0.0045);
      } else if (rmbDrag.moved) {
        const prevWorld = worldPointAtScreen(rmbDrag.lastX, rmbDrag.lastY);
        const nextWorld = worldPointAtScreen(e.clientX, e.clientY);
        if (prevWorld && nextWorld) {
          target.focus.x += prevWorld.x - nextWorld.x;
          target.focus.z += prevWorld.z - nextWorld.z;
          clampStrategicFocus(target.focus, bounds());
        }
      }
      rmbDrag.lastX = e.clientX; rmbDrag.lastY = e.clientY;
    }
  }

  function onPointerUp(e) {
    if (!active) return;
    if (e.pointerType === 'touch') {
      const rec = touches.get(e.pointerId);
      touches.delete(e.pointerId);
      if (touches.size < 2) pinch = null;
      if (rec && !rec.moved && touches.size === 0 && performance.now() - rec.startAt < 380) {
        cursor.x = rec.x;
        cursor.y = rec.y;
        cursor.hasPoint = true;
        cursor.overUi = false;
        callbacks.onTouchTap?.(rec.x, rec.y);
      }
      return;
    }

    if (e.button === 0 && lmbActive) {
      lmbActive = false;
      callbacks.onPrimaryUp?.();
    } else if (e.button === 1) {
      mmbDrag = null;
    } else if (e.button === 2 && rmbDrag) {
      const wasClick = !rmbDrag.moved;
      rmbDrag = null;
      if (wasClick) callbacks.onSecondaryClick?.();
    }
  }

  function onWheel(e) {
    if (!active || !e.deltaY) return;
    if (isUiTarget(e.target)) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    const steps = clamp(e.deltaY / 110, -2.5, 2.5);
    const anchor = worldPointAtScreen(e.clientX, e.clientY);
    zoomBy(steps, anchor);
  }

  function onContextMenu(e) {
    if (active) e.preventDefault();
  }

  function onBlur() {
    if (lmbActive) callbacks.onPrimaryUp?.();
    resetDrags();
  }

  function attachListeners() {
    if (listening) return;
    listening = true;
    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('keyup', onKeyUp, true);
    window.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('pointermove', onPointerMove, true);
    window.addEventListener('pointerup', onPointerUp, true);
    window.addEventListener('pointercancel', onPointerUp, true);
    window.addEventListener('wheel', onWheel, { capture: true, passive: false });
    window.addEventListener('contextmenu', onContextMenu, true);
    window.addEventListener('blur', onBlur);
  }

  function detachListeners() {
    if (!listening) return;
    listening = false;
    window.removeEventListener('keydown', onKeyDown, true);
    window.removeEventListener('keyup', onKeyUp, true);
    window.removeEventListener('pointerdown', onPointerDown, true);
    window.removeEventListener('pointermove', onPointerMove, true);
    window.removeEventListener('pointerup', onPointerUp, true);
    window.removeEventListener('pointercancel', onPointerUp, true);
    window.removeEventListener('wheel', onWheel, { capture: true });
    window.removeEventListener('contextmenu', onContextMenu, true);
    window.removeEventListener('blur', onBlur);
  }

  return {
    get active() { return active; },
    get transitioning() { return !!transition; },
    get tool() { return tool; },
    get cameraFn() { return cameraOverride; },
    get height() { return current.height; },
    get yaw() { return current.yaw; },
    get focus() { return { ...current.focus }; },
    open,
    close,
    setTool,
    recenter,
    zoomBy,
    rotateBy,
    pickRay,
    showEarthBrush,
    pulseEarth,
    setCursor(x, y) {
      cursor.x = x;
      cursor.y = y;
      cursor.hasPoint = true;
      cursor.overUi = false;
    },
    debugState() {
      return {
        active,
        transition: transition?.dir ?? null,
        tool,
        focus: { x: +current.focus.x.toFixed(1), y: +current.focus.y.toFixed(1), z: +current.focus.z.toFixed(1) },
        height: +current.height.toFixed(1),
        yaw: +current.yaw.toFixed(3),
        pitch: +current.pitch.toFixed(3),
      };
    },
    dispose() {
      close({ immediate: true, relock: false });
      group.parent?.remove(group);
      for (const res of owned) res.dispose();
    },
  };
}
