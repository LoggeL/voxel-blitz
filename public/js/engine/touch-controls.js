import { hudSize } from '../ui/hud-scale.js';
import { GRENADE_TYPE_IDS, GRENADE_POWER_STEPS } from '../../../shared/grenade-rules.js';

const DEFAULT_RADIUS = 54;
const DEFAULT_DEAD_ZONE = 0.14;
/** Quick press/release on a toggle button latches it instead of acting as a hold. */
export const TOUCH_TOGGLE_TAP_MS = 260;
const LOOK_DELTA_CLAMP_PX = 90;
/** Stick deflection that counts as a direction (touch joystick and pad move stick). */
export const TOUCH_MOVE_THRESHOLD = 0.2;
/** Forward stick deflection that auto-sprints on the touch joystick. */
export const TOUCH_SPRINT_THRESHOLD = 0.86;
/** Slop around the PIN BACK chip so a lift at its edge still cancels. */
const PIN_BACK_SLOP_PX = 10;
/** A look-zone lift within this travel counts as a tap (closes the open pouch, or goes to the HUD). */
const TAP_TRAVEL_PX = 12;
/** Holding the ammo card this long opens the weapon wheel instead of swapping. */
export const TOUCH_WEAPON_HOLD_MS = 320;
/** Dragging the ammo card down this far draws the previous weapon. */
export const TOUCH_WEAPON_SWIPE_PX = 24;

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function eventTime(event) {
  if (Number.isFinite(event?.timeStamp)) return event.timeStamp;
  return typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now()
    : Date.now();
}

/** Pure joystick shaping shared by the live control and its focused contract. */
export function joystickVector(dx, dy, radius = DEFAULT_RADIUS, deadZone = DEFAULT_DEAD_ZONE) {
  const safeRadius = Math.max(1, Number(radius) || DEFAULT_RADIUS);
  const dead = clamp(Number(deadZone) || 0, 0, 0.95);
  const distance = Math.hypot(Number(dx) || 0, Number(dy) || 0);
  if (distance <= safeRadius * dead) return Object.freeze({ x: 0, y: 0, magnitude: 0 });

  const rawMagnitude = Math.min(1, distance / safeRadius);
  const magnitude = (rawMagnitude - dead) / (1 - dead);
  const scale = distance > 0 ? magnitude / distance : 0;
  return Object.freeze({
    x: clamp((Number(dx) || 0) * scale, -1, 1),
    y: clamp((Number(dy) || 0) * scale, -1, 1),
    magnitude: clamp(magnitude, 0, 1),
  });
}

/** The one touch auto-sprint rule: the input and the stick's sprint cue both read it. */
export function touchSprintActive({ y = 0, magnitude = 0 } = {}) {
  return y < -TOUCH_MOVE_THRESHOLD && magnitude >= TOUCH_SPRINT_THRESHOLD;
}

/**
 * Toggle-button policy for ADS: a quick tap latches the action on
 * until the next tap; a long press behaves like a hold and releases with the finger.
 * Returns the held state the button should report after the release.
 */
export function resolveToggleRelease(heldMs, wasLatched) {
  if (wasLatched) return false;
  return Number(heldMs) < TOUCH_TOGGLE_TAP_MS;
}

/** Touch/coarse-pointer capability detection; ?touch=1 is the explicit QA override. */
export function shouldEnableTouchControls({
  windowRef = typeof window !== 'undefined' ? window : null,
  navigatorRef = typeof navigator !== 'undefined' ? navigator : null,
  locationRef = typeof location !== 'undefined' ? location : null,
} = {}) {
  try {
    if (new URLSearchParams(locationRef?.search || '').get('touch') === '1') return true;
  } catch (_) {}
  try {
    const matchMedia = windowRef?.matchMedia?.bind(windowRef);
    if (matchMedia?.('(pointer: coarse)')?.matches) return true;
    if (matchMedia?.('(pointer: fine)')?.matches) return false;
    return Number(navigatorRef?.maxTouchPoints) > 0;
  } catch (_) {
    return Number(navigatorRef?.maxTouchPoints) > 0;
  }
}

/** Contextual buttons that share the 32-bit visibility mask. */
const MASK_ACTIONS = Object.freeze([
  'fire', 'ads', 'jump', 'reload', 'interact', 'weapon', 'buy', 'medkit', 'build',
  'grenade', 'pouch', 'flightUp', 'flightDown', 'flightBrake',
  // Conquest: seat cycle, countermeasure and camera view while seated, full map, spot and the comm rose
  // on foot or seated, deploy while dead, the Support's MORTAR (place and man it) on foot.
  'vehicleSeat', 'countermeasure', 'bigMap', 'spot', 'deploy', 'vehicleView', 'comms', 'mortar',
  // Titanfall (docs/titanfall.md §8.2): the pilot's context chip (call titan / rodeo / battery) and
  // tactical, the titan's dash, abilities, core, smoke and the doomed eject.
  'callTitan', 'pilotTactical', 'titanDash', 'titanDefensive', 'titanTactical', 'titanOrdnance', 'titanCore',
  'titanSmoke', 'titanEject',
]);
const ACTION_BITS = Object.freeze(Object.fromEntries(MASK_ACTIONS.map((action, i) => [action, 1 << i])));
/** On-foot buttons; the mask above is full, so these have their own small one (footMask). */
const FOOT_BITS = Object.freeze({ crouch: 1, melee: 2 });
/** Every contextual button; the pause button is always available. */
export const TOUCH_ACTIONS = Object.freeze([...MASK_ACTIONS, ...Object.keys(FOOT_BITS)]);
/**
 * Conquest buttons act on the Conquest HUD and the vehicle controller, not on
 * Input (whose gameplay gate is closed while dead on the deploy screen). They
 * go to `onConquest(action)` when given, else to a `vb-conquest-action`
 * CustomEvent ({detail: {action}}) on the document's window, which ConquestHud
 * listens for.
 */
export const CONQUEST_TOUCH_ACTIONS = Object.freeze(['vehicleSeat', 'countermeasure', 'bigMap', 'spot', 'deploy', 'vehicleView', 'comms', 'mortar']);
export const CONQUEST_TOUCH_EVENT = 'vb-conquest-action';
const CONQUEST_ACTION_SET = new Set(CONQUEST_TOUCH_ACTIONS);
/**
 * Titanfall buttons act on the titanfall UI (public/js/titanfall/titan-ui.js): a
 * `vb-titanfall-action` CustomEvent ({detail: {action, down}}) on the window, on
 * press (down true) and on release (down false). Their visibility and faces come
 * from `context.titanfall`, which the titanfall UI supplies through
 * setTitanfallTouchSource while a titanfall match runs:
 * { layout: 'pilot'|'titan', context: label|null, ready: {action: 0..1}, doomed }.
 */
export const TITANFALL_TOUCH_ACTIONS = Object.freeze(['callTitan', 'pilotTactical', 'titanDash', 'titanDefensive', 'titanTactical',
  'titanOrdnance', 'titanCore', 'titanSmoke', 'titanEject']);
export const TITANFALL_TOUCH_EVENT = 'vb-titanfall-action';
const TITANFALL_ACTION_SET = new Set(TITANFALL_TOUCH_ACTIONS);
const TITAN_SEAT_ACTIONS = Object.freeze(['titanDash', 'titanDefensive', 'titanTactical', 'titanOrdnance', 'titanCore', 'titanSmoke']);
const TITANFALL_LABELS = Object.freeze({ callTitan: ['TITAN', 'Call titan'], pilotTactical: ['TAC', 'Pilot tactical'],
  titanDash: ['DASH', 'Titan dash'], titanDefensive: ['Q', 'Titan defensive (hold)'], titanTactical: ['E', 'Titan tactical'],
  titanOrdnance: ['G', 'Titan ordnance'], titanCore: ['CORE', 'Titan core'], titanSmoke: ['SMOKE', 'Electric smoke'],
  titanEject: ['EJECT', 'Eject (tap three times)'] });
let titanfallTouchSource = null;
/** Install the titanfall touch context source `() => object|null` (null removes it). */
export function setTitanfallTouchSource(source) { titanfallTouchSource = typeof source === 'function' ? source : null; }
function withTitanfall(context) {
  if (!context || !titanfallTouchSource) return context;
  let titanfall = null;
  try { titanfall = titanfallTouchSource() ?? null; } catch { titanfall = null; }
  return titanfall ? { ...context, titanfall } : context;
}
const vehicleCanDrive = context => context.vehicleCanDrive ?? (!context.vehicleRole || ['driver', 'pilot'].includes(context.vehicleRole));
const AIRCRAFT_TYPES = new Set(['helicopter', 'gunship', 'transport', 'plane']);
// The launcher has one view and no countermeasure. Its MODE and SNAP buttons reuse those two slots.
const isLauncher = context => context?.conquest === true && context.vehicleSeated === true
  && context.vehicleType === 'artillery' && context.vehicleSeatId === 'launcher';

/**
 * Which touch buttons a gameplay context earns. Null context (menu, dead, spectating)
 * shows nothing but pause; a wheelOpen or pouchOpen context keeps only pause while a
 * radial is up (the grenade pouch draws its own slots), as does scoreboardOpen. Pure
 * so the rule is contract-testable without DOM.
 */
function visibleTouchMask(context) {
  // The Conquest deploy screen replaces every gameplay control with one DEPLOY button.
  if (context?.deployOpen === true) return ACTION_BITS.deploy;
  if (!context || context.alive === false || context.wheelOpen || context.pouchOpen || context.scoreboardOpen) return 0;
  let mask = ACTION_BITS.jump;
  const conquest = context.conquest === true ? ACTION_BITS.bigMap | ACTION_BITS.spot | ACTION_BITS.comms
    : context.pings === true ? ACTION_BITS.spot | ACTION_BITS.comms : 0;
  const titanfall = context.titanfall && typeof context.titanfall === 'object' ? context.titanfall : null;
  if (titanfall?.layout === 'titan' && context.vehicleSeated) {
    // Seated in the own titan: fire plus the ability row; EJECT only while doomed.
    let titan = context.vehicleCanFire === true && context.canFire !== false ? ACTION_BITS.fire : 0;
    for (const action of TITAN_SEAT_ACTIONS) titan |= ACTION_BITS[action];
    // The context chip (EXIT) disembarks with a tap.
    return titan | (titanfall.doomed ? ACTION_BITS.titanEject : 0) | (titanfall.context ? ACTION_BITS.callTitan : 0);
  }
  if (context.vehicleSeated) {
    const drives = vehicleCanDrive(context);
    mask = drives ? ACTION_BITS.jump : 0;
    if (drives && AIRCRAFT_TYPES.has(context.vehicleType)) {
      mask = ACTION_BITS.flightUp | ACTION_BITS.flightDown | ACTION_BITS.flightBrake;
    }
    // The seat's weapon list decides (vehicleCanFire); legacy contexts fall back to the hull type.
    const canFire = context.vehicleRole === 'passenger'
      ? context.vehiclePersonalWeapons === true && context.vehicleCanFire === true
      : context.vehicleCanFire ?? (['tank', 'helicopter', 'gunship', 'plane', 'aa'].includes(context.vehicleType) ? context.canFire : false);
    if (canFire === true) mask |= ACTION_BITS.fire;
    if (Number(context.vehicleSeatCount) > 1) mask |= ACTION_BITS.vehicleSeat;
    if (drives && context.vehicleCountermeasure) mask |= ACTION_BITS.countermeasure;
    // VIEW cycles the seat's camera views (V on a keyboard), when it has more than one.
    if (Number(context.vehicleViewCount) > 1) mask |= ACTION_BITS.vehicleView;
    if (isLauncher(context)) mask |= ACTION_BITS.vehicleView | ACTION_BITS.countermeasure;
    return mask | conquest;
  }
  mask |= conquest;
  // MORTAR: a Support carrying the M-81 places and mans it (slot key 3 on a keyboard).
  if (conquest && context.canMortar === true) mask |= ACTION_BITS.mortar;
  if (titanfall?.layout === 'pilot') mask |= ACTION_BITS.pilotTactical | (titanfall.context ? ACTION_BITS.callTitan : 0);
  if (context.canFire !== false) {
    mask |= ACTION_BITS.fire | ACTION_BITS.ads;
  }
  if (context.canReload && !(context.handsFull && !context.buildMode)) mask |= ACTION_BITS.reload;
  if (context.canMedkit && !context.handsFull) mask |= ACTION_BITS.medkit;
  if (context.canInteract) mask |= ACTION_BITS.interact;
  if ((context.weaponCount ?? 2) > 1) mask |= ACTION_BITS.weapon;
  if (context.canBuy) mask |= ACTION_BITS.buy;
  if (context.canBuild) mask |= ACTION_BITS.build;
  if (context.canThrow && Number(context.grenadeTotal) > 0) {
    mask |= ACTION_BITS.grenade | ACTION_BITS.pouch;
  }
  return mask;
}

/** Buttons whose job changes, as [text, aria]: normally, in Bastion build mode, with a RIPTIDE disc to turn. */
const CONTEXT_LABELS = Object.freeze([
  ['fire', ['FIRE', 'Fire weapon; drag to aim while firing'], ['PLACE', 'Place the blueprint; drag to aim']],
  ['reload', ['LOAD', 'Reload'], ['ROTATE', 'Rotate the blueprint'], ['RETURN', 'Call the thrown discs back']],
  ['build', ['BUILD', 'Cycle build blueprint (Bastion)'], ['NEXT', 'Next blueprint, or leave build mode']],
]);

/** Crouch whenever the player is up on foot; quick melee whenever they may also attack. */
function footMask(context) {
  if (!context || context.deployOpen === true || context.alive === false || context.vehicleSeated || isOverlayOpen(context)) return 0;
  return FOOT_BITS.crouch | (context.canFire !== false && !context.handsFull ? FOOT_BITS.melee : 0);
}

/** The radials and the tapped-open scoreboard cover the thumb buttons for a moment. */
const isOverlayOpen = context => !!(context?.wheelOpen || context?.pouchOpen || context?.scoreboardOpen);

const shows = (action, mask, foot) => !!(FOOT_BITS[action] ? foot & FOOT_BITS[action] : mask & ACTION_BITS[action]);

export function visibleTouchActions(context) {
  const mask = visibleTouchMask(context);
  const foot = footMask(context);
  return new Set(TOUCH_ACTIONS.filter(action => shows(action, mask, foot)));
}

/** Face of the grenade button: the ready type id and its count, or nulls when none is ready. */
export function touchGrenadeFace(context) {
  const index = Number.isInteger(context?.grenadeReady) ? context.grenadeReady : -1;
  const type = GRENADE_TYPE_IDS[index] ?? null;
  const count = type && Array.isArray(context?.grenadeCounts)
    ? Math.max(0, Number(context.grenadeCounts[index]) || 0)
    : null;
  return Object.freeze({ type, count });
}

function addElement(documentRef, tag, className, parent, text = '') {
  const element = documentRef.createElement(tag);
  element.className = className;
  if (text) element.textContent = text;
  parent.appendChild(element);
  return element;
}

/**
 * Owns mobile-control DOM and pointer lifecycles only. Gameplay state remains
 * inside Input through the narrow callbacks supplied by its composition root.
 *
 * Layout: the look zone is the whole screen underneath everything else, so any
 * free thumb aims. The joystick floats to wherever the left thumb lands. The fire
 * button aims while held (drag to track). ADS and crouch support tap-to-toggle or
 * holding. Each pulse button has one action; the one exception is the ammo card
 * (tap: next weapon, hold: weapon wheel, drag down: previous weapon).
 */
export class TouchControls {
  constructor({
    documentRef = typeof document !== 'undefined' ? document : null,
    onMove = () => {},
    onLook = () => {},
    onHold = () => {},
    onPulse = () => {},
    onPause = () => {},
    onTap = () => {},
    onConquest = null,
  } = {}) {
    this.document = documentRef;
    this.onConquest = typeof onConquest === 'function' ? onConquest : null;
    this.onMove = onMove;
    this.onLook = onLook;
    this.onHold = onHold;
    this.onPulse = onPulse;
    this.onPause = onPause;
    this.onTap = onTap;
    this.root = null;
    this.dom = {};
    this.enabled = false;
    this._listeners = [];
    this._movePointer = null;
    this._moveCenter = null;
    this._moveRadius = DEFAULT_RADIUS;
    this._lookPointer = null;
    this._lookPoint = null;
    this._heldPointers = new Map();
    this._heldSince = new Map();
    this._latched = new Set();
    this._pulsePointers = new Map();
    this._weaponHoldTimer = null;
    this._pinBackArmed = false;
    this._powerIndex = -1;
    this._lookTap = null;
    this._context = null;
    this._seatKey = '';
    this._hidden = new Set();
    this._visibilityMask = null;
    this._paintedPowerIndex = undefined;
    this._spectating = false;
    this._options = { size: 'medium', hand: 'right' };
  }

  get options() { return { ...this._options }; }

  /**
   * Contextual visibility: buttons only exist while they can do something. A button
   * that hides mid-hold is released first so nothing stays latched behind the HUD.
   */
  setContext(context = null) {
    const next = withTitanfall(context && typeof context === 'object' ? context : null);
    const seatKey = next?.vehicleSeated ? `${next.vehicleType || ''}:${next.vehicleId || ''}:${next.vehicleSeatId || ''}` : '';
    if ((this._seatKey || '') !== seatKey) {
      // Still-visible controls release when changing vehicles or seats.
      for (const action of TOUCH_ACTIONS) this._releaseAction(action);
      this._resetMove();
      this.onMove?.({ x: 0, y: 0, magnitude: 0 });
      this._lookPointer = null;
      this._lookPoint = null;
      this._lookTap = null;
      this.dom.look?.classList.remove('is-engaged');
    }
    this._seatKey = seatKey;
    const spectatorOnly = this._spectating && next?.deployOpen !== true;
    const mask = spectatorOnly ? 0 : visibleTouchMask(next);
    const foot = spectatorOnly ? 0 : footMask(next);
    const visibility = foot * 2 ** 32 + (mask >>> 0);
    // A latched crouch stays down under a radial or the scoreboard: opening the wheel must not stand you up.
    const keepCrouch = !spectatorOnly && next?.alive !== false && !next?.vehicleSeated && isOverlayOpen(next);
    const changed = [];
    if (visibility !== this._visibilityMask) {
      for (const action of TOUCH_ACTIONS) {
        const hide = !shows(action, mask, foot);
        if (this._visibilityMask !== null && hide === this._hidden.has(action)) continue;
        if (hide) {
          this._hidden.add(action);
          if (!(action === 'crouch' && keepCrouch)) this._releaseAction(action);
        } else {
          this._hidden.delete(action);
        }
        changed.push(action);
      }
      this._visibilityMask = visibility;
    }
    // Dying (or boarding) while a radial is up still lets the kept crouch go.
    if (!keepCrouch && this._hidden.has('crouch') && this._latched.has('crouch')) this._releaseAction('crouch');
    // AIM as a blow (a relic in the hands): every tap is one, nothing latches.
    if (next?.aimTaps && !this._context?.aimTaps) this._releaseAction('ads');
    this._context = next;
    const canMove = !next?.scoreboardOpen && (!next?.vehicleSeated || vehicleCanDrive(next));
    if (!canMove && this._movePointer !== null) {
      this._resetMove();
      this.onMove?.({x:0,y:0,magnitude:0});
    }
    if (this.dom.move) {
      this.dom.move.hidden = !canMove;
      this.dom.move.setAttribute('aria-hidden', canMove ? 'false' : 'true');
    }
    const flying = next?.vehicleSeated && vehicleCanDrive(next) && AIRCRAFT_TYPES.has(next.vehicleType);
    const launcher = isLauncher(next);
    this.root?.classList.toggle('is-aircraft', !!flying);
    this.root?.classList.toggle('is-launcher', launcher);
    if (this.root) this.root.dataset.vehicleType = next?.vehicleSeated ? next.vehicleType || '' : '';
    for (const action of changed) {
      const button = this.dom[action];
      if (!button) continue;
      const hide = this._hidden.has(action);
      button.classList.toggle('is-hidden', hide);
      button.setAttribute('aria-hidden', hide ? 'true' : 'false');
    }
    if (this.dom.jump) {
      // Conquest: JUMP opens a parachute in a long fall ('ready') and cuts an open one.
      const [text, aria] = next?.vehicleSeated ? ['BRAKE', 'Brake vehicle'] : next?.chute === 'ready' ? ['CHUTE', 'Open parachute']
        : next?.chute === 'open' ? ['CUT', 'Cut parachute'] : ['JUMP', 'Jump'];
      if (this.dom.jump.textContent !== text) this.dom.jump.textContent = text;
      this.dom.jump.setAttribute('aria-label', aria);
    }
    for (const [action, normal, build, discs] of CONTEXT_LABELS) {
      const button = this.dom[action];
      const [text, aria] = (next?.buildMode && build) || (next?.discReturn && discs) || normal;
      if (!button || button.textContent === text) continue;
      button.textContent = text;
      button.setAttribute('aria-label', aria);
    }
    this.root?.classList.toggle('is-deploying', next?.deployOpen === true);
    this._paintDeploying();
    if (this.dom.deploy) {
      const label = typeof next?.deployLabel === 'string' && next.deployLabel ? next.deployLabel : 'DEPLOY';
      if (this.dom.deploy.textContent !== label) this.dom.deploy.textContent = label;
      this.dom.deploy.dataset.valid = String(next?.deployValid !== false);
    }
    if (this.dom.spot) {
      // Team pings (docs/pings.md): the same button marks whatever the crosshair is on.
      const label = next?.pings === true ? 'PING' : 'SPOT';
      if (this.dom.spot.textContent !== label) {
        this.dom.spot.textContent = label;
        this.dom.spot.setAttribute('aria-label', label === 'PING' ? 'Ping what you are aiming at for your team' : 'Spot the enemy you are aiming at');
      }
    }
    if (this.dom.mortar) {
      // The deployable button: MORTAR, the Engineer's FPV, CUT while the drone flies.
      const label = typeof next?.mortarLabel === 'string' && next.mortarLabel ? next.mortarLabel : 'MORTAR';
      if (this.dom.mortar.textContent !== label) this.dom.mortar.textContent = label;
      // Its art (CSS keyed on data-art): the mortar, or the drone for FPV and CUT.
      const art = label === 'MORTAR' ? 'mortar' : label === 'AMMO' ? 'ammocrate' : label === 'MED' ? 'medcrate' : 'fpv';
      if (this.dom.mortar.dataset.art !== art) this.dom.mortar.dataset.art = art;
    }
    if (this.dom.countermeasure) {
      const smoke = next?.vehicleCountermeasure === 'smoke';
      this.dom.countermeasure.textContent = launcher ? 'SNAP' : smoke ? 'SMOKE' : 'FLARES';
      this.dom.countermeasure.setAttribute('aria-label', launcher ? 'Snap launcher aim to a spotted target' : smoke ? 'Fire smoke screen' : 'Release flares');
      if (launcher) delete this.dom.countermeasure.dataset.ready;
      else this.dom.countermeasure.dataset.ready = String(next?.vehicleCountermeasureReady !== false);
    }
    this._paintVehicleView(next, launcher);
    if (this.dom.flightUp) this.dom.flightUp.setAttribute('aria-label', next?.vehicleType === 'plane' ? 'Pitch aircraft up' : 'Climb helicopter');
    if (this.dom.flightDown) this.dom.flightDown.setAttribute('aria-label', next?.vehicleType === 'plane' ? 'Pitch aircraft down' : 'Descend helicopter');
    this._paintGrenade(next);
    this._paintTitanfall(next?.titanfall ?? null);
    return changed;
  }

  /**
   * VIEW face: the active camera view's name (context.vehicleViewLabel, e.g. CHASE)
   * under a camera glyph (data-view, styles/conquest-cards.css); plain VIEW without one.
   */
  _paintVehicleView(next, launcher) {
    const button = this.dom.vehicleView;
    if (!button) return;
    const view = !launcher && typeof next?.vehicleViewLabel === 'string' ? next.vehicleViewLabel : '';
    const label = launcher ? 'MODE' : view || 'VIEW';
    if ((button.dataset.view ?? '') === view && button.textContent === label) return;
    button.textContent = label;
    button.dataset.view = view;
    button.setAttribute('aria-label', launcher ? 'Switch between HE rockets and cluster' : view ? `Next camera view (now ${view})` : 'Next camera view');
  }

  /** Titanfall button faces: the pilot context label and each ability's readiness (--ready, data-ready). */
  _paintTitanfall(titanfall) {
    if (!this.dom.callTitan) return;
    const label = typeof titanfall?.context === 'string' && titanfall.context ? titanfall.context : 'TITAN';
    if (this.dom.callTitan.textContent !== label) this.dom.callTitan.textContent = label;
    // Styling hooks: the chip's context (EMBARK is a hold ring, EXIT a seat chip) and the titanfall layout.
    // Other modes never get either attribute.
    const chip = this.dom.callTitan.dataset;
    if (chip && (chip.context ?? null) !== (titanfall ? label : null)) {
      if (titanfall) chip.context = label;
      else delete chip.context;
    }
    const layout = titanfall?.layout === 'titan' || titanfall?.layout === 'pilot' ? titanfall.layout : null;
    const root = this.root?.dataset;
    if (root && (root.titanfall ?? null) !== layout) {
      if (layout) root.titanfall = layout;
      else delete root.titanfall;
    }
    for (const action of TITANFALL_TOUCH_ACTIONS) {
      const button = this.dom[action];
      if (action !== 'callTitan') {
        const face = typeof titanfall?.labels?.[action] === 'string' && titanfall.labels[action] ? titanfall.labels[action] : TITANFALL_LABELS[action][0];
        if (button.textContent !== face) button.textContent = face;
      }
      const value = Number(titanfall?.ready?.[action]);
      const ready = Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : 1;
      const text = ready.toFixed(2);
      if (button.dataset.readyValue === text) continue;
      button.dataset.readyValue = text;
      button.dataset.ready = String(ready >= 1);
      button.style.setProperty('--ready', text);
    }
  }

  /**
   * Spectating keeps the controls up for camera look and pause only: the joystick
   * and every action chip hide whatever the gameplay context says.
   */
  setSpectating(active) {
    const next = !!active;
    if (next === this._spectating) return;
    this._spectating = next;
    this.root?.classList.toggle('is-spectating', next);
    this.document?.documentElement?.classList.toggle('vb-touch-spectating', next);
    if (next && this._movePointer !== null) {
      this._resetMove();
      this.onMove({ x: 0, y: 0, magnitude: 0 });
    }
    this.setContext(this._context);
  }

  /** Ready type icon (CSS keyed on data-type) and count, plus the lit power stop. */
  _paintGrenade(context) {
    const button = this.dom.grenade;
    if (!button) return;
    const face = touchGrenadeFace(context);
    const type = face.type || 'none';
    if (button.dataset.type !== type) button.dataset.type = type;
    const count = face.count === null ? '' : `×${face.count}`;
    if (this.dom.grenadeCount && this.dom.grenadeCount.textContent !== count) {
      this.dom.grenadeCount.textContent = count;
    }
    const authoritative = Number.isInteger(context?.grenadePowerIndex) ? context.grenadePowerIndex : null;
    this._paintPower(authoritative ?? this._powerIndex);
  }

  _paintPower(index) {
    if (index === this._paintedPowerIndex) return;
    this._paintedPowerIndex = index;
    for (const [i, chip] of (this.dom.grenadePowerChips || []).entries()) {
      chip.classList.toggle('is-selected', i === index);
    }
  }

  /** Touch pick from the grenade pouch radial (its controller owns the slot DOM). */
  pickPouchSlot(index) {
    if (!this.enabled || !Number.isInteger(index) || index < 0 || index >= GRENADE_TYPE_IDS.length) return;
    this.onPulse(`pouchSlot:${index}`);
  }

  /** Layout options: stick/button size and the dominant hand (mirrors the layout). */
  setOptions({ size, hand } = {}) {
    if (size === 'small' || size === 'medium' || size === 'large') this._options.size = size;
    if (hand === 'left' || hand === 'right') this._options.hand = hand;
    const root = this.root;
    if (!root) return this.options;
    root.classList.toggle('is-size-small', this._options.size === 'small');
    root.classList.toggle('is-size-large', this._options.size === 'large');
    root.classList.toggle('is-left-handed', this._options.hand === 'left');
    return this.options;
  }

  _releaseAction(action) {
    const button = this.dom[action];
    const wasHeld = this._heldPointers.has(action) || this._latched.has(action);
    this._heldPointers.delete(action);
    this._heldSince.delete(action);
    this._latched.delete(action);
    // A titanfall button that hides mid-press releases its held ability (defensive).
    if (TITANFALL_ACTION_SET.has(action) && this._pulsePointers.has(action)) this._titanfallAction(action, false);
    this._pulsePointers.delete(action);
    if (button) this._setPressed(button, action, false);
    if (action === 'grenade') this._endGrenadeHold();
    // A grenade whose button vanishes mid-hold is pinned back, never thrown blind.
    if (wasHeld && action === 'grenade') this.onPulse('grenadeCancel');
    if (wasHeld) this.onHold(action, false, eventTime(null));
  }

  mount(parent = this.document?.body) {
    if (this.root || !this.document || !parent) return this.root;
    const d = this.dom;
    const root = addElement(this.document, 'div', 'vb-touch-controls', parent);
    root.id = 'touch-controls';
    root.setAttribute('aria-label', 'Mobile game controls');
    root.setAttribute('aria-hidden', 'true');
    this.root = root;
    this.document.documentElement?.classList.add('vb-touch-mode');
    hudSize.apply();
    root.classList.toggle('is-spectating', this._spectating);
    this.document.documentElement?.classList.toggle('vb-touch-spectating', this._spectating);

    d.look = addElement(this.document, 'div', 'vb-touch-look-zone', root);
    d.look.id = 'touch-look-zone';
    d.look.setAttribute('aria-label', 'Drag to aim');

    d.move = addElement(this.document, 'div', 'vb-touch-move-zone', root);
    d.move.id = 'touch-move-zone';
    d.move.setAttribute('aria-label', 'Movement joystick');
    d.moveBase = addElement(this.document, 'div', 'vb-touch-stick-base', d.move);
    d.moveKnob = addElement(this.document, 'div', 'vb-touch-stick-knob', d.moveBase);

    d.pause = this._button(root, 'pause', 'Ⅱ', 'Pause');
    d.fire = this._button(root, 'fire', 'FIRE', 'Fire weapon; drag to aim while firing');
    d.ads = this._button(root, 'ads', 'AIM', 'Aim down sights (tap to toggle, hold to hold)');
    d.jump = this._button(root, 'jump', 'JUMP', 'Jump');
    d.crouch = this._button(root, 'crouch', 'CROUCH', 'Crouch (tap to toggle, hold to hold)');
    d.melee = this._button(root, 'melee', 'MELEE', 'Quick pickaxe hit');
    d.flightUp = this._button(root, 'flightUp', 'UP', 'Climb helicopter');
    d.flightDown = this._button(root, 'flightDown', 'DOWN', 'Descend helicopter');
    d.flightBrake = this._button(root, 'flightBrake', 'BRAKE', 'Brake aircraft');
    d.reload = this._button(root, 'reload', 'LOAD', 'Reload');
    d.medkit = this._button(root, 'medkit', 'HEAL', 'Use medkit or cancel healing');
    d.interact = this._button(root, 'interact', 'USE', 'Interact');
    d.weapon = this._button(root, 'weapon', '⇄', 'Next weapon; hold for the weapon wheel; drag down for the previous weapon');
    d.buy = this._button(root, 'buy', 'BUY', 'Open armory');
    d.build = this._button(root, 'build', 'BUILD', 'Cycle build blueprint (Bastion)');
    d.vehicleSeat = this._button(root, 'vehicleSeat', 'SEAT', 'Switch to the next free seat');
    d.countermeasure = this._button(root, 'countermeasure', 'FLARES', 'Release flares');
    d.bigMap = this._button(root, 'bigMap', 'MAP', 'Open the battlefield map');
    d.spot = this._button(root, 'spot', 'SPOT', 'Spot the enemy you are aiming at');
    d.deploy = this._button(root, 'deploy', 'DEPLOY', 'Deploy at the selected spawn');
    d.vehicleView = this._button(root, 'vehicleView', 'VIEW', 'Next camera view');
    d.comms = this._button(root, 'comms', 'COMMS', 'Comm rose: requests, callouts and squad orders');
    d.mortar = this._button(root, 'mortar', 'MORTAR', 'Place the M-81 mortar ahead and man it');
    for (const action of TITANFALL_TOUCH_ACTIONS) {
      d[action] = this._button(root, action, TITANFALL_LABELS[action][0], TITANFALL_LABELS[action][1]);
      d[action].classList.add('vb-touch-titanfall');
    }
    d.grenade = this._button(root, 'grenade', '',
      'Throw ready grenade (tap to throw, hold to aim, lift to throw)');
    d.grenade.dataset.type = 'none';
    d.grenadeIcon = addElement(this.document, 'span', 'vb-touch-grenade-icon', d.grenade);
    d.grenadeIcon.setAttribute('aria-hidden', 'true');
    d.grenadeCount = addElement(this.document, 'span', 'vb-touch-grenade-count', d.grenade);
    d.pouch = this._button(root, 'pouch', '', 'Open grenade pouch');
    addElement(this.document, 'span', 'vb-touch-pouch-bag', d.pouch).setAttribute('aria-hidden', 'true');
    // Held-grenade overlay: the other thumb taps a power stop; the grenade thumb
    // slides onto PIN BACK and lifts to cancel. Both only show while the hold lasts.
    d.grenadePower = addElement(this.document, 'div', 'vb-touch-grenade-power', root);
    d.grenadePower.id = 'touch-grenade-power';
    d.grenadePower.setAttribute('aria-label', 'Grenade throw power');
    d.grenadePowerChips = [];
    for (let i = GRENADE_POWER_STEPS.length - 1; i >= 0; i--) {
      const label = i === 0 ? 'LOB' : `${Math.round(GRENADE_POWER_STEPS[i] * 100)}`;
      const chip = addElement(this.document, 'button', 'vb-touch-grenade-power-chip', d.grenadePower, label);
      chip.type = 'button';
      chip.dataset.power = String(i);
      chip.setAttribute('aria-label', `Throw power ${label}`);
      d.grenadePowerChips[i] = chip;
    }
    d.pinBack = addElement(this.document, 'div', 'vb-touch-pin-back', root, 'PIN BACK');
    d.pinBack.id = 'touch-pin-back';
    d.pinBack.setAttribute('aria-hidden', 'true');

    // Context may arrive before mount or survive a remount; paint the new nodes.
    this._visibilityMask = null;
    this._paintedPowerIndex = undefined;

    this._bindMove();
    this._bindLook();
    this._bindHold(d.fire, 'fire', { look: true });
    this._bindHold(d.ads, 'ads', { toggle: true });
    this._bindHold(d.jump, 'jump');
    this._bindHold(d.crouch, 'crouch', { toggle: true });
    this._bindPulse(d.melee, 'melee');
    this._bindHold(d.flightUp, 'flightUp');
    this._bindHold(d.flightDown, 'flightDown');
    this._bindHold(d.flightBrake, 'flightBrake');
    this._bindHold(d.interact, 'interact');
    this._bindPulse(d.reload, 'reload');
    this._bindPulse(d.medkit, 'medkit');
    this._bindWeapon(d.weapon);
    this._bindPulse(d.buy, 'buy');
    this._bindPulse(d.build, 'build');
    this._bindPulse(d.pouch, 'pouch');
    for (const action of CONQUEST_TOUCH_ACTIONS) this._bindPulse(d[action], action);
    for (const action of TITANFALL_TOUCH_ACTIONS) this._bindTitanfall(d[action], action);
    this._bindGrenade(d.grenade);
    d.grenadePowerChips.forEach((chip, i) => this._bindPowerChip(chip, i));
    this._bindPulse(d.pause, 'pause');
    this.setOptions(this._options);
    this.setContext(this._context);
    this._listen(root, 'contextmenu', (event) => event.preventDefault());
    return root;
  }

  _button(parent, action, text, label) {
    const button = addElement(
      this.document,
      'button',
      `vb-touch-button vb-touch-${action}`,
      parent,
      text,
    );
    button.id = `touch-${action}`;
    button.type = 'button';
    button.dataset.action = action;
    button.setAttribute('aria-label', label);
    button.setAttribute('aria-pressed', 'false');
    return button;
  }

  _listen(target, type, handler, options) {
    target.addEventListener(type, handler, options);
    this._listeners.push([target, type, handler, options]);
  }

  _capture(element, event) {
    try { element.setPointerCapture?.(event.pointerId); } catch (_) {}
  }

  _bindMove() {
    const zone = this.dom.move;
    const base = this.dom.moveBase;
    const update = (event) => {
      if (!this.enabled || event.pointerId !== this._movePointer || !this._moveCenter || this._context?.scoreboardOpen ||
          (this._context?.vehicleSeated && !vehicleCanDrive(this._context))) return;
      event.preventDefault();
      const vector = joystickVector(
        event.clientX - this._moveCenter.x,
        event.clientY - this._moveCenter.y,
        this._moveRadius,
      );
      const throwPx = this._moveRadius * 0.62;
      this.dom.moveKnob.style.transform =
        `translate(${(vector.x * throwPx).toFixed(2)}px, ${(vector.y * throwPx).toFixed(2)}px)`;
      zone.classList.toggle('is-engaged', vector.magnitude > 0);
      zone.classList.toggle('is-sprinting', touchSprintActive(vector));
      this.onMove(vector);
    };
    const release = (event) => {
      if (event.pointerId !== this._movePointer) return;
      event.preventDefault();
      this._resetMove();
      this.onMove({ x: 0, y: 0, magnitude: 0 });
    };
    this._listen(zone, 'pointerdown', (event) => {
      if (!this.enabled || this._spectating || this._movePointer !== null || this._context?.scoreboardOpen ||
          (this._context?.vehicleSeated && !vehicleCanDrive(this._context))) return;
      event.preventDefault();
      this._movePointer = event.pointerId;
      this._capture(zone, event);
      // Floating stick: the base re-centers under the thumb, clamped inside the zone.
      const zoneRect = zone.getBoundingClientRect();
      const baseRect = base.getBoundingClientRect();
      const half = Math.max(32, Math.min(baseRect.width, baseRect.height) * 0.5);
      const cx = clamp(event.clientX, zoneRect.left + half, zoneRect.right - half);
      const cy = clamp(event.clientY, zoneRect.top + half, zoneRect.bottom - half);
      base.style.left = `${(cx - zoneRect.left - half).toFixed(1)}px`;
      base.style.top = `${(cy - zoneRect.top - half).toFixed(1)}px`;
      base.style.bottom = 'auto';
      this._moveCenter = { x: cx, y: cy };
      this._moveRadius = half;
      update(event);
    });
    this._listen(zone, 'pointermove', update);
    this._listen(zone, 'pointerup', release);
    this._listen(zone, 'pointercancel', release);
    this._listen(zone, 'lostpointercapture', release);
  }

  _bindLook() {
    const zone = this.dom.look;
    const release = (event) => {
      if (event.pointerId !== this._lookPointer) return;
      event.preventDefault();
      const tap = this._lookTap;
      this._lookPointer = null;
      this._lookPoint = null;
      this._lookTap = null;
      zone.classList.remove('is-engaged');
      if (!tap || event.type !== 'pointerup' || !this.enabled
          || Math.hypot(event.clientX - tap.x, event.clientY - tap.y) > TAP_TRAVEL_PX) return;
      // Tapping outside the open pouch closes it (the 'pouch' pulse toggles it).
      if (tap.pouch) {
        if (this._context?.pouchOpen) this.onPulse('pouch');
      } else {
        // Any other tap goes to the HUD: the match header opens the scoreboard.
        this.onTap(tap.x, tap.y);
      }
    };
    this._listen(zone, 'pointerdown', (event) => {
      if (!this.enabled || this._lookPointer !== null) return;
      event.preventDefault();
      this._lookPointer = event.pointerId;
      this._lookPoint = { x: event.clientX, y: event.clientY };
      this._lookTap = { x: event.clientX, y: event.clientY, pouch: !!this._context?.pouchOpen };
      zone.classList.add('is-engaged');
      this._capture(zone, event);
    });
    this._listen(zone, 'pointermove', (event) => {
      if (!this.enabled || event.pointerId !== this._lookPointer || !this._lookPoint) return;
      event.preventDefault();
      this._emitLook(event, this._lookPoint);
    });
    this._listen(zone, 'pointerup', release);
    this._listen(zone, 'pointercancel', release);
    this._listen(zone, 'lostpointercapture', release);
  }

  _emitLook(event, point) {
    const dx = clamp(event.clientX - point.x, -LOOK_DELTA_CLAMP_PX, LOOK_DELTA_CLAMP_PX);
    const dy = clamp(event.clientY - point.y, -LOOK_DELTA_CLAMP_PX, LOOK_DELTA_CLAMP_PX);
    point.x = event.clientX;
    point.y = event.clientY;
    // A drag over the open scoreboard never turns the camera.
    if ((dx !== 0 || dy !== 0) && !this._context?.scoreboardOpen) this.onLook(dx, dy);
  }

  _setPressed(button, action, held) {
    button.classList.toggle('is-held', held);
    button.classList.toggle('is-latched', this._latched.has(action));
    button.setAttribute('aria-pressed', held ? 'true' : 'false');
  }

  /**
   * Hold button. `toggle` buttons latch on a quick tap and release on the next tap;
   * `look` buttons forward drag deltas so you can track a target while firing.
   */
  _bindHold(button, action, { toggle = false, look = false } = {}) {
    let lookPoint = null;
    const release = (event) => {
      if (this._heldPointers.get(action) !== event.pointerId) return;
      event.preventDefault();
      event.stopPropagation();
      this._heldPointers.delete(action);
      lookPoint = null;
      const heldMs = eventTime(event) - (this._heldSince.get(action) ?? eventTime(event));
      this._heldSince.delete(action);
      if (toggle && event.type === 'pointerup') {
        const wasLatched = this._latched.has(action);
        this._latched.delete(action);
        const stillHeld = !(action === 'ads' && this._context?.aimTaps) && resolveToggleRelease(heldMs, wasLatched);
        if (stillHeld) this._latched.add(action);
        this._setPressed(button, action, stillHeld);
        if (!stillHeld) this.onHold(action, false, eventTime(event));
        return;
      }
      this._latched.delete(action);
      this._setPressed(button, action, false);
      this.onHold(action, false, eventTime(event));
    };
    this._listen(button, 'pointerdown', (event) => {
      if (!this.enabled || this._hidden.has(action) || this._heldPointers.has(action)) return;
      event.preventDefault();
      event.stopPropagation();
      this._heldPointers.set(action, event.pointerId);
      this._heldSince.set(action, eventTime(event));
      this._capture(button, event);
      if (look) lookPoint = { x: event.clientX, y: event.clientY };
      if (this._latched.has(action)) {
        // Second tap on a latched toggle: the release handler turns it off.
        this._setPressed(button, action, true);
        return;
      }
      this._setPressed(button, action, true);
      this.onHold(action, true, eventTime(event));
    });
    if (look) {
      this._listen(button, 'pointermove', (event) => {
        if (!this.enabled || this._heldPointers.get(action) !== event.pointerId || !lookPoint) return;
        event.preventDefault();
        this._emitLook(event, lookPoint);
      });
    }
    this._listen(button, 'pointerup', release);
    this._listen(button, 'pointercancel', release);
    this._listen(button, 'lostpointercapture', release);
  }

  /**
   * Grenade button: press begins the hold (Input tells a tap from a hold by time),
   * lift throws. Drag aims like fire; lifting over the PIN BACK chip cancels instead.
   * A cancelled pointer (system gesture, lost capture) pins back rather than throwing.
   */
  _bindGrenade(button) {
    const action = 'grenade';
    let lookPoint = null;
    const release = (event) => {
      if (this._heldPointers.get(action) !== event.pointerId) return;
      event.preventDefault();
      event.stopPropagation();
      const pinBack = event.type !== 'pointerup' || this._overPinBack(event);
      this._heldPointers.delete(action);
      this._heldSince.delete(action);
      lookPoint = null;
      this._setPressed(button, action, false);
      this._endGrenadeHold();
      // Cancel first so the release that follows has nothing left to throw.
      if (pinBack) this.onPulse('grenadeCancel');
      this.onHold(action, false, eventTime(event));
    };
    this._listen(button, 'pointerdown', (event) => {
      if (!this.enabled || this._hidden.has(action) || this._heldPointers.has(action)) return;
      event.preventDefault();
      event.stopPropagation();
      this._heldPointers.set(action, event.pointerId);
      this._heldSince.set(action, eventTime(event));
      this._capture(button, event);
      lookPoint = { x: event.clientX, y: event.clientY };
      this._setPressed(button, action, true);
      this.root?.classList.add('is-grenade-held');
      // Input refused the hold (cooldown, empty, build): no strip, no PIN BACK, no power taps.
      if (this.onHold(action, true, eventTime(event)) === false) {
        this._heldPointers.delete(action);
        this._heldSince.delete(action);
        lookPoint = null;
        this._setPressed(button, action, false);
        this._endGrenadeHold();
      }
    });
    this._listen(button, 'pointermove', (event) => {
      if (!this.enabled || this._heldPointers.get(action) !== event.pointerId || !lookPoint) return;
      event.preventDefault();
      const armed = this._overPinBack(event);
      if (armed !== this._pinBackArmed) {
        this._pinBackArmed = armed;
        this.dom.pinBack?.classList.toggle('is-armed', armed);
      }
      // Parked on PIN BACK: stop turning the camera while the thumb decides.
      if (armed) {
        lookPoint.x = event.clientX;
        lookPoint.y = event.clientY;
        return;
      }
      this._emitLook(event, lookPoint);
    });
    this._listen(button, 'pointerup', release);
    this._listen(button, 'pointercancel', release);
    this._listen(button, 'lostpointercapture', release);
  }

  _overPinBack(event) {
    const rect = this.dom.pinBack?.getBoundingClientRect?.();
    if (!rect || !(rect.width > 0 && rect.height > 0)) return false;
    return event.clientX >= rect.left - PIN_BACK_SLOP_PX && event.clientX <= rect.right + PIN_BACK_SLOP_PX
      && event.clientY >= rect.top - PIN_BACK_SLOP_PX && event.clientY <= rect.bottom + PIN_BACK_SLOP_PX;
  }

  _endGrenadeHold() {
    this._pinBackArmed = false;
    this._powerIndex = -1;
    this.root?.classList.remove('is-grenade-held');
    this.dom.pinBack?.classList.remove('is-armed');
    for (const [index, chip] of (this.dom.grenadePowerChips || []).entries()) {
      chip.classList.remove('is-held');
      this._pulsePointers.delete(`grenadePower:${index}`);
    }
    this._paintGrenade(this._context);
  }

  /** Power stop: a tap by the free thumb while a grenade is held; no drag-to-dial. */
  _bindPowerChip(chip, index) {
    const key = `grenadePower:${index}`;
    this._listen(chip, 'pointerdown', (event) => {
      if (!this.enabled || !this._heldPointers.has('grenade') || this._pulsePointers.has(key)) return;
      event.preventDefault();
      event.stopPropagation();
      this._pulsePointers.set(key, event.pointerId);
      chip.classList.add('is-held');
      this._capture(chip, event);
    });
    const release = (event) => {
      if (this._pulsePointers.get(key) !== event.pointerId) return;
      event.preventDefault();
      event.stopPropagation();
      this._pulsePointers.delete(key);
      chip.classList.remove('is-held');
      if (!this.enabled || !this._heldPointers.has('grenade') || event.type !== 'pointerup') return;
      this._powerIndex = index;
      this._paintGrenade(this._context);
      this.onPulse(key);
    };
    this._listen(chip, 'pointerup', release);
    this._listen(chip, 'pointercancel', release);
    this._listen(chip, 'lostpointercapture', release);
  }

  /** One action on release. Cancelled or hidden presses never activate. */
  _bindPulse(button, action) {
    this._listen(button, 'pointerdown', (event) => {
      if (!this.enabled || this._hidden.has(action) || this._pulsePointers.has(action)) return;
      event.preventDefault();
      event.stopPropagation();
      this._pulsePointers.set(action, event.pointerId);
      this._setPressed(button, action, true);
      this._capture(button, event);
    });
    const release = (event) => {
      if (this._pulsePointers.get(action) !== event.pointerId) return;
      event.preventDefault();
      event.stopPropagation();
      this._pulsePointers.delete(action);
      this._setPressed(button, action, false);
      if (!this.enabled || this._hidden.has(action) || event.type !== 'pointerup') return;
      if (action === 'pause') this.onPause();
      else if (CONQUEST_ACTION_SET.has(action)) this._conquestAction(action);
      else this.onPulse(action);
    };
    this._listen(button, 'pointerup', release);
    this._listen(button, 'pointercancel', release);
    this._listen(button, 'lostpointercapture', release);
  }

  /**
   * Ammo card: a tap swaps to the next weapon, a still hold opens the weapon wheel
   * (the lift that follows does nothing, the wheel takes the next touch), and a
   * downward drag draws the previous weapon.
   */
  _bindWeapon(button) {
    const action = 'weapon';
    let start = null;
    let moved = false;
    const stop = () => {
      if (this._weaponHoldTimer !== null) clearTimeout(this._weaponHoldTimer);
      this._weaponHoldTimer = null;
    };
    const swipedDown = (event) => {
      const dx = event.clientX - start.x;
      const dy = event.clientY - start.y;
      return dy >= TOUCH_WEAPON_SWIPE_PX && dy > Math.abs(dx);
    };
    const end = () => {
      stop();
      button.classList.remove('is-swipe');
      this._pulsePointers.delete(action);
      this._setPressed(button, action, false);
    };
    this._listen(button, 'pointerdown', (event) => {
      if (!this.enabled || this._hidden.has(action) || this._pulsePointers.has(action)) return;
      event.preventDefault();
      event.stopPropagation();
      const id = event.pointerId;
      this._pulsePointers.set(action, id);
      this._setPressed(button, action, true);
      this._capture(button, event);
      start = { x: event.clientX, y: event.clientY };
      moved = false;
      stop();
      this._weaponHoldTimer = setTimeout(() => {
        this._weaponHoldTimer = null;
        if (!this.enabled || moved || this._pulsePointers.get(action) !== id) return;
        end();
        this.onPulse('weaponWheel');
      }, TOUCH_WEAPON_HOLD_MS);
    });
    this._listen(button, 'pointermove', (event) => {
      if (this._pulsePointers.get(action) !== event.pointerId || !start) return;
      if (Math.hypot(event.clientX - start.x, event.clientY - start.y) > TAP_TRAVEL_PX) {
        moved = true;
        stop();
      }
      // The card says what a lift would do now, before the finger leaves it.
      button.classList.toggle('is-swipe', swipedDown(event));
    });
    const release = (event) => {
      if (this._pulsePointers.get(action) !== event.pointerId) return;
      event.preventDefault();
      event.stopPropagation();
      end();
      if (!this.enabled || this._hidden.has(action) || event.type !== 'pointerup' || !start) return;
      if (swipedDown(event)) this.onPulse('lastWeapon');
      else if (!moved) this.onPulse(action);
    };
    this._listen(button, 'pointerup', release);
    this._listen(button, 'pointercancel', release);
    this._listen(button, 'lostpointercapture', release);
  }

  /** Titanfall button: acts on press (a dash must not wait for the lift), reports the release. */
  _bindTitanfall(button, action) {
    this._listen(button, 'pointerdown', (event) => {
      if (!this.enabled || this._hidden.has(action) || this._pulsePointers.has(action)) return;
      event.preventDefault();
      event.stopPropagation();
      this._pulsePointers.set(action, event.pointerId);
      this._setPressed(button, action, true);
      this._capture(button, event);
      this._titanfallAction(action, true);
    });
    const release = (event) => {
      if (this._pulsePointers.get(action) !== event.pointerId) return;
      event.preventDefault();
      event.stopPropagation();
      this._pulsePointers.delete(action);
      this._setPressed(button, action, false);
      this._titanfallAction(action, false);
    };
    this._listen(button, 'pointerup', release);
    this._listen(button, 'pointercancel', release);
    this._listen(button, 'lostpointercapture', release);
  }

  _titanfallAction(action, down) {
    const target = this.document?.defaultView ?? (typeof window !== 'undefined' ? window : null);
    const Event = target?.CustomEvent ?? globalThis.CustomEvent;
    if (target?.dispatchEvent && typeof Event === 'function') target.dispatchEvent(new Event(TITANFALL_TOUCH_EVENT, { detail: { action, down: !!down } }));
  }

  setEnabled(enabled) {
    const next = !!enabled;
    if (next === this.enabled) return;
    this.enabled = next;
    this.root?.classList.toggle('is-active', next);
    this.root?.setAttribute('aria-hidden', next ? 'false' : 'true');
    if (!next) this.reset(true);
    this._paintDeploying();
  }

  /** Route one Conquest button press (see CONQUEST_TOUCH_ACTIONS). */
  _conquestAction(action) {
    if (isLauncher(this._context)) {
      if (action === 'vehicleView') action = 'launcherMode';
      else if (action === 'countermeasure') action = 'launcherSnap';
    }
    if (this.onConquest) { this.onConquest(action); return; }
    const target = this.document?.defaultView ?? (typeof window !== 'undefined' ? window : null);
    const Event = target?.CustomEvent ?? globalThis.CustomEvent;
    if (target?.dispatchEvent && typeof Event === 'function') target.dispatchEvent(new Event(CONQUEST_TOUCH_EVENT, { detail: { action } }));
  }

  /**
   * `vb-touch-deploying` on the document while the touch DEPLOY button is
   * usable, so the deploy screen hides its own button only when this one
   * really stands in for it.
   */
  _paintDeploying() {
    const on = !!this.root && this.enabled && this._context?.deployOpen === true && !this._hidden.has('deploy');
    this.document?.documentElement?.classList?.toggle('vb-touch-deploying', on);
  }

  reset(notify = true) {
    if (notify) {
      this.onMove({ x: 0, y: 0, magnitude: 0 });
      const released = new Set([...this._heldPointers.keys(), ...this._latched]);
      if (released.has('grenade')) this.onPulse('grenadeCancel');
      for (const action of released) this.onHold(action, false, eventTime(null));
      for (const action of this._pulsePointers.keys()) if (TITANFALL_ACTION_SET.has(action)) this._titanfallAction(action, false);
    }
    this._lookTap = null;
    this._endGrenadeHold();
    this._resetMove();
    this._lookPointer = null;
    this._lookPoint = null;
    this._heldPointers.clear();
    this._heldSince.clear();
    this._latched.clear();
    this._pulsePointers.clear();
    this.dom.look?.classList.remove('is-engaged');
    for (const button of this.root?.querySelectorAll?.('.vb-touch-button') || []) {
      button.classList.remove('is-held', 'is-latched', 'is-swipe');
      button.setAttribute('aria-pressed', 'false');
    }
  }

  /** Drops the joystick pointer and re-docks the floating stick. */
  _resetMove() {
    this._movePointer = null;
    this._moveCenter = null;
    if (this.dom.moveKnob) this.dom.moveKnob.style.transform = 'translate(0px, 0px)';
    if (this.dom.moveBase) {
      this.dom.moveBase.style.left = '';
      this.dom.moveBase.style.top = '';
      this.dom.moveBase.style.bottom = '';
    }
    this.dom.move?.classList.remove('is-engaged', 'is-sprinting');
  }

  dispose() {
    this.setEnabled(false);
    for (const [target, type, handler, options] of this._listeners) {
      target.removeEventListener(type, handler, options);
    }
    this._listeners.length = 0;
    this.root?.remove();
    this.document?.documentElement?.classList.remove('vb-touch-mode', 'vb-touch-spectating', 'vb-touch-deploying');
    hudSize.apply();
    this.root = null;
    this.dom = {};
  }
}
