// The fire control of GRAND BERTHA: a look down on the valley through ground glass. The soldier at the glass stands still
// in his trench; mouse, right stick, WASD or a finger move the mark, one press fires. Afterwards the glass may be kept
// until the shell has landed. The server decides everything (extras/bertha/index.js); this sends `aim`, `mark`, `fire`, `leave`.
import * as THREE from '../../../vendor/three.module.js';
import { BERTHA, SHELLS, clampMark, stationOf } from '../../../../../shared/invasion/extras/bertha.js';
import { displaySettings } from '../../../ui/display-settings.js';
import { isTypingTarget } from '../../../keybindings.js';

const FOV = 60, BACK = 0.5, HEIGHT = 0.87;   // the eye: west of the mark and above it, shares of the distance
const DISTANCE = 116, MARKERS = 200, SEND_MS = 160;
const IRIS_S = 0.15;
/** Below this health the glass is dropped. */
const DROP_HEALTH = 30;
/** Keys that still reach the game while somebody looks through the glass. */
const PASS = new Set(['Escape', 'Tab', 'Enter', 'KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'ShiftLeft', 'ShiftRight', 'F11', 'F5', 'F12']);

const make = (tag, cls, parent, text) => { const n = document.createElement(tag); n.className = cls; if (text !== undefined) n.textContent = text; parent?.appendChild(n); return n; };
const setText = (node, text) => { if (node.textContent !== text) node.textContent = text; };
const setData = (node, key, value) => { if (node.dataset[key] !== value) node.dataset[key] = value; };
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

/** The sight: two rings as the ground shows them (seen at an angle), cross hairs with mils, a slow graduated ring. */
function reticle() {
  let ticks = '', mils = '';
  for (let i = 0; i < 72; i++) { const a = i / 72 * Math.PI * 2, r = i % 6 ? 466 : 456; ticks += `M${(Math.cos(a) * r).toFixed(1)} ${(Math.sin(a) * r).toFixed(1)}L${(Math.cos(a) * 474).toFixed(1)} ${(Math.sin(a) * 474).toFixed(1)}`; }
  for (let i = 1; i <= 8; i++) for (const s of [-1, 1]) { const d = 46 + i * 42, h = i % 2 ? 6 : 11; mils += `M${s * d} ${-h}V${h}M${-h} ${s * d}H${h}`; }
  return `<svg viewBox="-500 -500 1000 1000" width="100%" height="100%" overflow="visible" fill="none" stroke="currentColor">
    <g stroke-width="2" opacity=".55"><path class="is-turning" d="${ticks}"/><circle r="480"/></g>
    <g stroke-width="2" opacity=".8"><path d="M-440 0H-34M34 0H440M0 -440V-34M0 34V440"/><path d="${mils}"/></g>
    <ellipse data-ring="outer" stroke-width="3" stroke-dasharray="26 12"/><ellipse data-ring="core" stroke-width="2"/>
    <path stroke-width="4" d="M-22 -22l9 9M22 -22l-9 9M-22 22l9 -9M22 22l-9 -9"/><circle r="3" fill="currentColor"/></svg>`;
}

function dots() {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(MARKERS * 3), 3).setUsage(THREE.DynamicDrawUsage));
  geometry.setAttribute('look', new THREE.BufferAttribute(new Float32Array(MARKERS * 2), 2).setUsage(THREE.DynamicDrawUsage));
  const material = new THREE.ShaderMaterial({
    uniforms: { ratio: { value: 1 } }, transparent: true, depthTest: false, depthWrite: false,
    vertexShader: 'attribute vec2 look; uniform float ratio; varying float vOwn; void main() { vOwn = look.y; gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 ); gl_PointSize = look.x * ratio; }',
    fragmentShader: `varying float vOwn; void main() { vec2 p = gl_PointCoord * 2.0 - 1.0; float d = vOwn > 0.5 ? length( p ) : abs( p.x ) + abs( p.y ); if ( d > 1.0 ) discard;
      vec3 c = vOwn > 0.5 ? vec3( 0.3, 0.8, 1.0 ) : vec3( 1.0, 0.27, 0.2 ); gl_FragColor = vec4( mix( c, vec3( 0.02 ), smoothstep( 0.66, 0.78, d ) ), 0.92 ); }`,
  });
  const points = new THREE.Points(geometry, material);
  points.frustumCulled = false; points.visible = false; points.renderOrder = 20; points.userData.noShadow = true;
  return points;
}

/** `hooks`: { touch, refused(reason), onOptics(open) } */
export function createControl(ctx, hooks) {
  const input = ctx.input, touch = hooks.touch;
  const root = make('section', 'xbf', document.body);
  root.hidden = true; root.dataset.touch = touch ? '1' : '0';
  root.setAttribute('aria-label', 'Grand Bertha fire control');
  make('div', 'xbf-glass', root);
  const sight = make('div', 'xbf-reticle', root);
  sight.innerHTML = reticle();
  const rings = { outer: sight.querySelector('[data-ring="outer"]'), core: sight.querySelector('[data-ring="core"]') };
  const time = make('div', 'xbf-time', root), timeValue = make('b', '', time);
  time.append('FLIGHT');
  const title = make('div', 'xbf-title', root);
  make('b', '', title, 'GRAND BERTHA');
  const sub = make('span', '', title);
  const read = make('div', 'xbf-read', root);
  const row = label => { const box = make('div', '', read, label), value = make('b', '', box); return { box, value }; };
  const range = row('RANGE'), hostiles = row('MACHINES'), friends = row('OWN TROOPS'), health = row('YOU');
  const count = make('div', 'xbf-count', root), countValue = make('b', '', count), countText = document.createTextNode('');
  count.append(countText); count.hidden = true;
  const foot = make('div', 'xbf-foot', root), shells = make('div', 'xbf-shells', foot);
  const cards = SHELLS.map((spec, i) => {
    const node = make('button', 'xbf-shell', shells);
    node.type = 'button'; node.tabIndex = -1; node.style.setProperty('--own', spec.color);
    make('kbd', '', node, String(i + 1)); make('b', '', node, spec.name);
    const note = make('span', '', node, spec.note);
    press(node, () => pick(i));
    return { node, note };
  });
  const left = make('div', 'xbf-left', foot), leftBar = make('i', '', left);
  const hints = make('div', 'xbf-hints', foot);
  const buttons = make('div', 'xbf-buttons', foot);
  const leaveButton = make('button', 'xbf-btn', buttons, 'LEAVE'), fireButton = make('button', 'xbf-btn is-fire', buttons, 'FIRE');
  press(leaveButton, () => close()); press(fireButton, () => fire());
  const iris = make('div', 'xbf-iris', document.body);
  iris.hidden = true;
  const points = dots();
  ctx.root.add(points);

  function press(node, fn) {
    node.addEventListener('pointerdown', event => { event.preventDefault(); event.stopPropagation(); fn(); });
    for (const type of ['touchstart', 'touchend', 'mousedown', 'click']) node.addEventListener(type, event => event.stopPropagation());
  }

  // idle | ask (sent, waiting for the server) | in (iris closes) | aim | watch (fired) | out
  let mode = 'idle', since = 0, clock = 0, shell = 0, sentAt = 0, sent = '', fired = 0, landedAt = 0, hadServer = false, hintKey = '', drawn = '', pad = false, dragging = null, deadline = 0;
  const mark = { x: 0, z: 0 }, eye = new THREE.Vector3(), drift = { x: 0, z: 0 };
  let ground = 40, fog = null, restore = [], savedFov = 60;

  const state = () => ctx.state?.x?.bertha ?? null;
  const post = () => ctx.mapMeta?.invasion?.lines?.find(l => l.n === ctx.state?.front)?.post ?? null;
  const act = (verb, ...args) => ctx.act(['inv:x:bertha', verb, ...args].join(':'));
  const has = i => ((state()?.n ?? 1) >> i) & 1;
  const looking = () => mode === 'aim' || mode === 'watch';
  const own = () => { const a = state()?.a; return a && String(a[0]) === String(ctx.selfId) ? a : null; };

  function canLook() {
    const app = ctx.app;
    return ctx.self?.state === 'alive' && !!ctx.player?.alive && !app.vehicleController?.active && !app.killcam?.active && !app.spectator?.active && !app.conquestHud?.bigMap?.open
      && app.session?.gameplayInputEnabled !== false && ctx.match?.phase !== 'post' && !['victory', 'defeat'].includes(ctx.state?.phase);
  }

  function open() {
    if (mode !== 'idle' || !canLook()) return false;
    if (!act('aim')) return false;
    mode = 'ask'; since = clock;
    return true;
  }

  function enter(a) {
    shell = a[1]; mark.x = a[2]; mark.z = a[3]; drift.x = drift.z = 0;
    ground = ctx.groundAt(mark.x, 88, mark.z);
    mode = 'in'; since = clock; hadServer = true; fired = landedAt = 0; sent = ''; deadline = clock + BERTHA.aimMs / 1000;
    iris.hidden = false;
    hooks.onOptics?.(true);
    // The body in the trench keeps its stance and nothing else; the movement keys push the mark.
    const keys = input.getKeys;
    const still = function (...args) {
      const k = keys.apply(this, args);
      drift.x = (k.forward ? 1 : 0) - (k.back ? 1 : 0); drift.z = (k.right ? 1 : 0) - (k.left ? 1 : 0);
      return { ...k, forward: false, back: false, left: false, right: false, jump: false, sprint: false, interact: false, reload: false, leanLeft: false, leanRight: false };
    };
    const wrapped = Object.hasOwn(input, 'getKeys');
    input.getKeys = still;
    restore.push(() => { if (input.getKeys !== still) return; if (wrapped) input.getKeys = keys; else delete input.getKeys; });
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('wheel', onWheel, { capture: true, passive: false });
    restore.push(() => { window.removeEventListener('keydown', onKey, true); window.removeEventListener('wheel', onWheel, { capture: true }); });
    input.setUiCapture?.({
      move: (dx, dy) => push(dx * 0.1, dy * 0.1),
      stick: (x, y, dt) => { pad = true; push(x * dt * 62, y * dt * 62); },
      press: (button, source) => { if (source === 'pad') pad = true; if (button === 0) fire(); else if (button === 2) close(); },
    });
    restore.push(() => input.setUiCapture?.(null));
  }

  /** Move the mark: `right` and `down` in metres on the glass (right is +Z, down is -X: the east is up). */
  function push(right, down) {
    if (mode !== 'aim') return;
    mark.z += right; mark.x -= down;
  }

  function pick(i) {
    if (mode !== 'aim' || i < 0 || i >= SHELLS.length) return;
    if (!has(i)) { cards[i].node.animate?.([{ transform: 'translateX(-4px)' }, { transform: 'translateX(4px)' }, { transform: 'none' }], { duration: 160 }); return; }
    if (i !== shell) { shell = i; hooks.onShell?.(); }
  }
  function step(by) {
    for (let i = 1; i <= SHELLS.length; i++) { const next = (shell + by * i + SHELLS.length * 3) % SHELLS.length; if (has(next)) { pick(next); return; } }
  }

  function fire() {
    if (mode !== 'aim' || clock - since < 0.25) return;
    if (!act('fire', mark.x.toFixed(1), mark.z.toFixed(1), SHELLS[shell].id)) return;
    mode = 'watch'; fired = clock;
    input.setUiCapture?.({ move() {}, stick() {}, press: button => { if (clock - fired > 0.4 && (button === 2 || button === 0)) close(); } });
  }

  function onKey(event) {
    if (isTypingTarget(event.target) || PASS.has(event.code)) { if (event.code === 'Escape') close(true); return; }
    event.preventDefault(); event.stopImmediatePropagation();
    if (event.repeat) return;
    const digit = /^(?:Digit|Numpad)([1-9])$/.exec(event.code);
    if (digit) pick(Number(digit[1]) - 1);
    else if (event.code === 'Space') fire();
    else if (event.code === 'KeyI' || event.code === 'KeyF' || event.code === 'KeyB') close();
    else if (event.code === 'KeyQ') step(-1);
    else if (event.code === 'KeyE') step(1);
  }
  let wheelAt = 0;
  function onWheel(event) {
    event.preventDefault(); event.stopImmediatePropagation();
    if (!event.deltaY || clock - wheelAt < 0.16) return;
    wheelAt = clock; step(Math.sign(event.deltaY));
  }

  // A finger drags the ground under the sight.
  root.addEventListener('pointerdown', event => { if (touch && !dragging) { dragging = { id: event.pointerId, x: event.clientX, y: event.clientY }; root.setPointerCapture?.(event.pointerId); event.preventDefault(); } });
  root.addEventListener('pointermove', event => {
    if (dragging?.id !== event.pointerId) return;
    const metres = 2 * distance() * Math.tan(FOV * Math.PI / 360) / Math.max(1, window.innerHeight);
    push((dragging.x - event.clientX) * metres, (dragging.y - event.clientY) * metres / HEIGHT);
    dragging.x = event.clientX; dragging.y = event.clientY;
  });
  const drop = event => { if (dragging?.id === event.pointerId) dragging = null; };
  root.addEventListener('pointerup', drop); root.addEventListener('pointercancel', drop);
  for (const type of ['touchstart', 'touchmove', 'touchend']) root.addEventListener(type, event => { event.stopPropagation(); if (event.cancelable) event.preventDefault(); }, { passive: false });

  /** Narrow screens look from higher up, so the widest shell still fits. */
  function distance() {
    const aspect = window.innerWidth / Math.max(1, window.innerHeight);
    return Math.max(DISTANCE, SHELLS[0].radius * 1.32 / (Math.tan(FOV * Math.PI / 360) * aspect));
  }

  function close(now = false) {
    if (mode === 'idle' || mode === 'out') return;
    const was = mode;
    if (was === 'aim' || was === 'ask' || was === 'in') act('leave');
    for (const undo of restore.splice(0)) undo();
    drift.x = drift.z = 0; dragging = null;
    if (was === 'ask') { mode = 'idle'; return; }
    hooks.onOptics?.(false);
    mode = 'out'; since = clock;
    if (now || was === 'in') leave();
  }
  /** Back in one's own eyes. */
  function leave() {
    root.hidden = true; points.visible = false;
    document.body.classList.remove('xb-looking');
    ctx.cameraOverride = null;
    const scene = ctx.scene, camera = ctx.camera;
    if (fog !== null && scene?.fog) scene.fog.density = fog;
    fog = null;
    if (camera) { camera.fov = savedFov; camera.updateProjectionMatrix(); }
  }

  function camera(cam) {
    const d = distance();
    eye.set(mark.x - BACK * d, ground + HEIGHT * d, mark.z);
    cam.position.copy(eye);
    cam.rotation.set(-Math.atan2(HEIGHT, BACK), -Math.PI / 2, 0, 'YXZ');
    if (cam.fov !== FOV) { cam.fov = FOV; cam.updateProjectionMatrix(); }
    // Thin air: the mist of the valley is meant for eyes on the ground.
    if (ctx.scene?.fog && fog !== null) ctx.scene.fog.density = fog * 0.3;
    return true;
  }

  function show() {
    root.hidden = false; points.visible = true;
    document.body.classList.add('xb-looking');
    savedFov = ctx.camera?.fov ?? 60;
    fog = Number.isFinite(ctx.scene?.fog?.density) ? ctx.scene.fog.density : null;
    ctx.cameraOverride = camera;
  }

  function markers() {
    const p = points.geometry.attributes.position, l = points.geometry.attributes.look, spec = SHELLS[shell], reach = spec.radius ** 2;
    let n = 0, near = 0, mates = 0;
    for (const u of ctx.units?.units.values() ?? []) {
      if (!u.present || u.die || !(u.hp > 0)) continue;
      if ((u.x - mark.x) ** 2 + (u.z - mark.z) ** 2 < reach) near++;
      if (n < MARKERS) { p.setXYZ(n, u.x, u.y + (u.def?.height ?? 2) * 0.5, u.z); l.setXY(n++, u.def?.boss ? 22 : ['heavy', 'siege'].includes(u.def?.armor) ? 15 : 8, 0); }
    }
    for (const m of ctx.players ?? []) {
      if (m.state !== 'alive' || !Number.isFinite(m.x)) continue;
      if ((m.x - mark.x) ** 2 + (m.z - mark.z) ** 2 < reach) mates++;
      if (n < MARKERS) { p.setXYZ(n, m.x, m.y + 1, m.z); l.setXY(n++, String(m.id) === String(ctx.selfId) ? 14 : 10, 1); }
    }
    points.geometry.setDrawRange(0, n);
    p.needsUpdate = l.needsUpdate = true;
    points.material.uniforms.ratio.value = ctx.renderer?.getPixelRatio?.() ?? 1;
    setText(hostiles.value, String(near)); setText(friends.value, String(mates));
    setData(friends.box, 'alarm', mates ? '1' : '0');
  }

  function dress(serverNow) {
    const spec = SHELLS[shell], d = distance(), s = state()?.s ?? null, at = post();
    const key = `${shell}|${state()?.n}|${window.innerWidth}x${window.innerHeight}`;
    if (key !== drawn) {
      drawn = key;
      root.style.setProperty('--tone', spec.color);
      cards.forEach((card, i) => { setData(card.node, 'on', i === shell ? '1' : '0'); setData(card.node, 'locked', has(i) ? '0' : '1'); setText(card.note, has(i) ? SHELLS[i].note : SHELLS[i].unlock); });
      // Metres on the ground to units of the drawing (1000 across the box).
      const unit = window.innerHeight / (2 * d * Math.tan(FOV * Math.PI / 360)) * 1000 / Math.max(1, sight.clientWidth || Math.min(700, 0.74 * Math.min(window.innerWidth, window.innerHeight)));
      for (const [ring, r] of [[rings.outer, spec.radius], [rings.core, spec.core]]) { ring.setAttribute('rx', (r * unit).toFixed(1)); ring.setAttribute('ry', (r * unit * HEIGHT).toFixed(1)); }
    }
    if (at) { const gun = stationOf(at); setText(range.value, `${Math.round(Math.hypot(mark.x - gun.x, mark.z - gun.z))} M`); }
    const hp = Math.round(ctx.self?.hp ?? 0);
    setText(health.value, String(hp)); setData(health.box, 'alarm', hp < 45 ? '1' : '0');
    setText(timeValue, `${(BERTHA.flightMs / 1000).toFixed(1)} S`);
    setText(sub, mode === 'watch' ? (landedAt ? 'IMPACT' : s && serverNow >= s[5] ? 'SHELL IN THE AIR' : 'CREW IS LAYING HER') : 'FIRE CONTROL');
    leftBar.style.transform = `scaleX(${mode === 'aim' ? clamp((deadline - clock) / (BERTHA.aimMs / 1000), 0, 1).toFixed(3) : 0})`;
    count.hidden = !(mode === 'watch' && s && serverNow && !landedAt);
    if (!count.hidden) {
      const flying = serverNow >= s[5], left = Math.max(0, (flying ? s[6] : s[5]) - serverNow) / 1000;
      setText(countValue, flying ? left.toFixed(1) : String(Math.max(1, Math.ceil(left)))); setData(count, 'fly', flying ? '1' : '0');
      if (countText.data !== (flying ? 'IMPACT' : 'FIRE IN')) countText.data = flying ? 'IMPACT' : 'FIRE IN';
    }
    if (!touch) {
      const items = mode === 'watch' ? [[pad ? 'B' : 'RMB', 'BACK TO THE TRENCH']]
        : pad ? [['RT', 'FIRE'], ['STICK', 'MOVE'], ['X', 'SHELL'], ['B', 'LEAVE']] : [['LMB', 'FIRE'], ['MOUSE', 'MOVE'], ['WHEEL', 'SHELL'], ['RMB', 'LEAVE']];
      const next = JSON.stringify(items);
      if (next !== hintKey) { hintKey = next; hints.textContent = ''; for (const [k, label] of items) { const h = make('span', '', hints); make('kbd', '', h, k); h.append(label); } }
    }
    fireButton.hidden = mode !== 'aim';
    shells.style.visibility = mode === 'watch' ? 'hidden' : '';
  }

  return {
    get busy() { return mode !== 'idle'; },
    get looking() { return looking(); },
    /** The mark in one's own hands runs ahead of the server's: { x, z, shell } while aiming. */
    get mark() { return mode === 'aim' ? { x: mark.x, z: mark.z, shell } : null; },
    open, close,
    refused(reason) { if (mode === 'ask' || mode === 'aim' || (mode === 'watch' && clock - fired < 1.2 && !state()?.s)) { close(); hooks.refused?.(reason); } },
    /** The shell came down: keep looking for a moment. */
    landed() { if (mode === 'watch') landedAt = clock; },

    update(dt) {
      clock += dt;
      if (mode === 'idle') return;
      const a = own(), s = state()?.s ?? null, t = clock - since;
      if (mode === 'ask') {
        if (a) enter(a); else if (t > 1.5) mode = 'idle';
        return;
      }
      if (mode === 'in') {
        const k = t / IRIS_S;
        iris.style.opacity = clamp(k, 0, 1);
        if (k >= 1) { mode = 'aim'; since = clock; show(); }
      } else if (mode === 'out') {
        const k = t / IRIS_S;
        if (k >= 1 && !root.hidden) leave();
        iris.style.opacity = k < 1 && !root.hidden ? clamp(k, 0, 1) : clamp(2 - k, 0, 1);
        if (k >= 2) { mode = 'idle'; iris.hidden = true; iris.style.opacity = 0; }
        if (root.hidden) return;
      } else iris.style.opacity = clamp(1 - t / (IRIS_S * 1.6), 0, 1) * (fired ? 0 : 1);
      if (!looking() && mode !== 'out') return;
      if (looking()) {
        const pressed = input.padButtons?.pressed;
        if (pressed?.crouch) { pad = true; input._padCrouchSince = -Infinity; close(); }
        else if (pressed?.reload) { pad = true; step(1); }
        if (!canLook() || (ctx.self?.hp ?? 100) < DROP_HEALTH) close();
      }
      if (mode === 'aim') {
        const speed = 46 * dt;
        mark.x += drift.x * speed; mark.z += drift.z * speed;
        const at = post(), size = ctx.mapMeta?.dimensions ?? ctx.mapMeta?.size ?? { sx: 1024, sz: 320 };
        if (at) Object.assign(mark, clampMark(at, mark.x, mark.z, { sx: size.sx ?? 1024, sz: size.sz ?? 320 }));
        // The server let go of it (time is up, the line fell).
        if (!a && t > 0.8) { close(); return; }
        const next = `mark:${Math.round(mark.x)}:${Math.round(mark.z)}:${SHELLS[shell].id}`, now = clock * 1000;
        if (next !== sent && now - sentAt > SEND_MS) { sent = next; sentAt = now; act(next); }
      } else if (mode === 'watch') {
        if (landedAt ? clock - landedAt > 2.6 : !s && clock - fired > 1.5) close();
      }
      ground += (ctx.groundAt(mark.x, 88, mark.z) - ground) * Math.min(1, dt * (displaySettings().reducedMotion ? 2 : 5));
      markers();
      dress(ctx.serverTime?.() ?? ctx.snapshot?.serverNow ?? 0);
    },
    dispose() {
      close(true);
      if (!root.hidden) leave();
      points.parent?.remove(points); points.geometry.dispose(); points.material.dispose();
      root.remove(); iris.remove();
    },
  };
}
