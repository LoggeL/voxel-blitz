import { bindingLabel } from '../keybindings.js';
// Radial weapon wheel overlay. The pure geometry helpers are shared with the
// input seam; the controller owns the #weapon-wheel dialog and mirrors the
// buy-menu lifecycle: a body-level fixed-id root that starts hidden, an
// idempotent ensure(), guarded host callbacks, and a real dispose().
//
// The wheel is a donut of at most eight big segments. Up to eight entries get a
// segment each; a longer roster is folded into its categories, and the segment
// under the pointer opens a tray with the other weapons of that category.
import { el } from './hud-support.js';

/** Vectors shorter than this (normalized against the full ring radius) select nothing. */
export const WHEEL_DEAD_ZONE = 0.32;

/** Passing this radius on a one-weapon segment confirms a flick; hovering stays open. */
export const WHEEL_COMMIT_RADIUS = 1.4;

/** Longest roster that still gets one segment per weapon; longer ones are grouped. */
export const WHEEL_SEGMENT_LIMIT = 8;

/** The steered cursor stops here, so a hard flick can still come back in one move. */
const WHEEL_REACH = 2.1;

/** Where the cursor dot rides while it points inside the ring, just within the hub. */
const CURSOR_RIM = 0.42;

/** Outside this radius an open tray keeps its segment while the pointer heads for its cards. */
const TRAY_LATCH_RADIUS = 1;

/** Space between ring and tray, and the least margin to the viewport edge (px). */
const TRAY_GAP = 10;
const TRAY_EDGE = 6;
/** Narrowest card beside the ring, and in a line above or below it, before it wraps (px). */
const TRAY_MIN_SIDE_CARD = 96;
const TRAY_MIN_LINE_CARD = 84;

/** Wheel degrees of a screen vector: 0 is straight up, growing clockwise. */
const wheelDegrees = (x, y) => (Math.atan2(y, x) * 180) / Math.PI + 90;
/** Folds an angle difference into [-180, 180). */
const wrapDegrees = deg => ((((deg + 180) % 360) + 360) % 360) - 180;

/**
 * Angle in degrees of slot `index` around a `count`-slot wheel, in atan2
 * space: -90deg is straight up (slot 0 sits at the top) and the value grows
 * clockwise. Normalized to [0, 360).
 *
 * @param {number} index Zero-based slot index.
 * @param {number} count Total slot count.
 * @returns {number} Normalized angle in [0, 360).
 */
export function wheelAngleForSlot(index, count) {
  if (!Number.isFinite(index) || !Number.isFinite(count) || count <= 0) return 0;
  const deg = -90 + (360 * index) / count;
  return ((deg % 360) + 360) % 360;
}

/**
 * Maps a normalized wheel vector to a slot index. Slot 0 is at the top and
 * slots grow clockwise; the half-up sector boundary rounds outward.
 *
 * @param {number} x Normalized vector X (1 == full ring deflection).
 * @param {number} y Normalized vector Y (+Y is down, matching screen space).
 * @param {number} count Total slot count.
 * @param {number} [deadZone=WHEEL_DEAD_ZONE] Radius below which nothing is selected.
 * @returns {number} Slot index, or -1 inside the dead zone / for bad input.
 */
export function wheelSlotFromVector(x, y, count, deadZone = WHEEL_DEAD_ZONE) {
  if (!Number.isFinite(x) || !Number.isFinite(y)) return -1;
  if (!Number.isFinite(count) || count <= 0) return -1;
  if (Math.hypot(x, y) < deadZone) return -1;
  const deg = ((Math.atan2(y, x) * 180) / Math.PI + 90 + 360) % 360;
  return Math.round(deg / (360 / count)) % count;
}

/**
 * Kit layout (Conquest, Titanfall): every entry carries a `role`. The wheel then
 * draws one segment per entry in the given order, captioned with its role.
 */
function isKitLayout(entries) {
  return Array.isArray(entries) && entries.length > 0 && entries.every(entry => !!entry?.role);
}

/**
 * Segments of a wheel, clockwise from the top. `members` are indices into
 * `entries` (the index every pick and highlight reports). Kit entries keep the
 * given order; others sort by their category `order`, and a roster longer than
 * WHEEL_SEGMENT_LIMIT shares one segment per category `group`.
 *
 * @param {Array<{id: string, role?: string, group?: string, groupLabel?: string, order?: number}>} entries
 * @returns {Array<{key: string, caption: string, group: ?string, members: number[]}>}
 */
export function wheelSegments(entries) {
  const list = Array.isArray(entries) ? entries : [];
  const kit = isKitLayout(list);
  const indices = list.map((_, index) => index);
  if (!kit) indices.sort((a, b) => (list[a]?.order ?? a) - (list[b]?.order ?? b) || a - b);
  const grouped = !kit && list.length > WHEEL_SEGMENT_LIMIT && list.every(entry => !!entry?.group);
  const segments = [];
  for (const index of indices) {
    const entry = list[index];
    const last = segments[segments.length - 1];
    if (grouped && last?.group === entry.group) {
      last.members.push(index);
      continue;
    }
    segments.push({
      key: grouped ? entry.group : entry?.id || String(index),
      caption: (kit ? entry.role : entry?.groupLabel) || '',
      group: entry?.group || null,
      members: [index],
    });
  }
  return segments;
}

/**
 * Cheap identity signature for an entries array: every field the wheel renders.
 * Slot identity (length + ids) alone would swallow live ammo/ownership/current
 * refreshes, so the diff must see them too.
 */
function _entriesSignature(entries) {
  if (!Array.isArray(entries)) return '';
  return `${entries.length}:` + entries.map((entry) => (
    entry ? `${entry.id}|${entry.name}|${entry.ammo}|${entry.key}|${entry.role || ''}|${entry.group || ''}|${entry.owned ? 1 : 0}|${entry.current ? 1 : 0}|${entry.empty ? 1 : 0}${entry.dry ? 1 : 0}` : 'null'
  )).join(',');
}

/** Ammo text. The RIPTIDE has no reserve: its "mag / reserve" reads as discs in hand. */
function wheelAmmoLabel(entry) {
  const ammo = (entry && entry.ammo) || '';
  if (entry?.id !== 'glaive') return ammo;
  const discs = /^(\d+) \//.exec(ammo);
  return discs ? `${discs[1]} DISC${discs[1] === '1' ? '' : 'S'}` : ammo;
}

/** Key badge text; an unbound or digit-less weapon shows none. */
function wheelKeyLabel(entry) {
  const key = entry?.key || '';
  return key === 'UNBOUND' ? '' : key;
}

/** Touch sessions read drag/lift copy instead of key hints. */
function touchMode() {
  return typeof document !== 'undefined' && !!document.documentElement?.classList?.contains('vb-touch-mode');
}

/** textContent setter that skips identical writes (cheap diff). */
function _setText(node, value) {
  if (node && node.textContent !== value) node.textContent = value;
}

/** Ammo readout: the loaded figure large, reserve or unit small; the text stays `value`. */
function _setAmmo(parts, value) {
  if (!parts) return;
  const split = /^(\S+)(.*)$/.exec(value);
  _setText(parts.big, split ? split[1] : '');
  _setText(parts.small, split ? split[2] : '');
  // PLACE / LAUNCH are words, not counts.
  parts.node.classList.toggle('is-word', /^[A-Z]/.test(value));
}

function _ammoNode(parent, cls) {
  const node = el('div', cls, parent);
  return { node, big: el('b', '', node), small: el('i', '', node) };
}

function _setImage(img, entry) {
  const src = entry?.icon || '';
  if (img.getAttribute('src') !== src) img.setAttribute('src', src);
  if (entry?.id) img.dataset.weaponId = entry.id;
  else img.removeAttribute('data-weapon-id');
}

/** The icon, name, ammo and badge block shared by ring segments and tray cards. */
function _weaponNodes(node) {
  const iconFrame = el('span', 'vb-wheel-icon-frame', node);
  const icon = el('img', 'vb-wheel-icon vb-weapon-art', iconFrame);
  icon.alt = '';
  icon.decoding = 'async';
  icon.draggable = false;
  const name = el('div', 'vb-wheel-name', node);
  const ammo = _ammoNode(node, 'vb-wheel-ammo');
  const foot = el('div', 'vb-wheel-foot', node);
  const key = el('div', 'vb-wheel-key', foot);
  el('span', 'vb-wheel-tag', foot).textContent = 'EQUIPPED';
  return { node, icon, name, ammo, key };
}

function _patchWeapon(item, entry) {
  _setImage(item.icon, entry);
  _setText(item.name, entry?.name || '');
  _setAmmo(item.ammo, wheelAmmoLabel(entry));
  _setText(item.key, wheelKeyLabel(entry));
  if (item.node.dataset.weaponId !== (entry?.id || '')) item.node.dataset.weaponId = entry?.id || '';
  item.node.classList.toggle('is-current', !!entry?.current);
  item.node.classList.toggle('is-locked', !entry?.owned);
  item.node.classList.toggle('is-dry', !!entry?.dry);
  item.node.classList.toggle('is-empty', !!entry?.empty);
}

/**
 * Owns the #weapon-wheel dialog: ring segments, category tray, center hub,
 * highlight state, and the pointer-capture path used for touch. Display strings
 * arrive pre-formed on the entries; this class never imports game modules.
 */
export class WeaponWheelController {
  /**
   * @param {object} [host] Optional callback host: onPick(slot), onCancel().
   */
  constructor(host = {}) {
    this.host = host;
    this.dom = {};
    this._callbacks = null;
    this._open = false;
    this._entries = [];
    this._entriesSig = '';
    this._segments = [];
    /** Per segment, the entry index it currently offers. */
    this._chosen = [];
    /** Segment key -> weapon id chosen during this opening. */
    this._chosenNow = new Map();
    /** Category -> weapon id last chosen in it, across openings. */
    this._memory = new Map();
    this._highlight = -1;
    this._traySegment = -1;
    /** Directions that keep the open tray's segment beyond the ring, or null. */
    this._traySpan = null;
    /** Viewport the open tray was placed in. */
    this._trayViewport = '';
    this._expanded = -1;
    this._ownsRoot = false;
    this._pointerInteractive = false;
    this._canMovePointer = null;
    this._pointerId = null;
    this._ringRadius = 1;
    this._vecX = 0;
    this._vecY = 0;
    this._pointerHandlers = null;
  }

  /**
   * Creates (once) or adopts the body-level #weapon-wheel root and rebuilds
   * its static chrome. Safe to call repeatedly; existing DOM is re-created in
   * place like buy-menu's ensureBuyMenu().
   *
   * @returns {HTMLElement} The wheel root element.
   */
  ensure() {
    if (this.dom.root) return this.dom.root;

    let root = document.getElementById('weapon-wheel');
    if (!root) {
      root = el('div', 'hidden', document.body, 'weapon-wheel');
      this._ownsRoot = true;
    }
    root.setAttribute('role', 'dialog');
    root.setAttribute('aria-modal', 'true');
    root.setAttribute('aria-label', 'Weapon wheel');
    root.setAttribute('aria-hidden', 'true');
    root.classList.add('hidden');
    root.innerHTML = '';
    root.style.display = 'none';

    const ring = el('div', 'vb-wheel-ring', root);
    ring.style.setProperty('--vb-wheel-commit-diameter', `${WHEEL_COMMIT_RADIUS * 100}%`);
    // The hovered segment's fill and outer edge (CSS conic wedge).
    const wedge = el('span', 'vb-wheel-wedge', ring);
    const hub = el('div', 'vb-wheel-hub', ring);
    const hubIcon = el('img', 'vb-wheel-hub-icon vb-weapon-art', hub);
    hubIcon.alt = '';
    hubIcon.draggable = false;
    const hubName = el('div', 'vb-wheel-hub-name', hub);
    const hubAmmo = _ammoNode(hub, 'vb-wheel-hub-ammo');
    const hubCls = el('div', 'vb-wheel-hub-cls', hub);
    const hubHint = el('div', 'vb-wheel-hub-hint', hub);
    hubName.textContent = 'MOVE TO SELECT';
    const tray = el('div', 'vb-wheel-tray hidden', root);
    const cursor = el('span', 'vb-wheel-cursor', ring);

    this.dom = { root, ring, cursor, wedge, hub, hubIcon, hubName, hubAmmo, hubCls, hubHint, tray, slots: [], ticks: [], cards: [] };
    this._attachPointerHandlers();
    return root;
  }

  /**
   * Wires the guarded callbacks and ensures the DOM.
   *
   * @param {{onPick?: Function, onCancel?: Function}} [config]
   */
  setup({ onPick, onCancel } = {}) {
    this._callbacks = { onPick, onCancel };
    this.ensure();
  }

  /**
   * Opens the wheel. Entries with a `role` use the kit layout.
   *
   * @param {Array<{id: string, name: string, cls: string, icon: string,
   *   key: string, ammo: string, owned: boolean, current: boolean,
   *   role?: string, group?: string, groupLabel?: string, order?: number,
   *   dry?: boolean, empty?: boolean}>} entries
   * @param {{pointerInteractive?: boolean}} [options] Enables the touch
   *   pointer-capture path (drag to aim, release to pick).
   * @returns {boolean} True when the wheel opened.
   */
  open(entries, { pointerInteractive = false } = {}) {
    if (!Array.isArray(entries) || entries.length < 1) return false;
    this.ensure();
    this._highlight = -1;
    this._traySegment = -1;
    this._expanded = -1;
    this._chosenNow.clear();
    this._entriesSig = _entriesSignature(entries);
    this.setEntries(entries);
    this._open = true;
    this._pointerId = null;
    this._vecX = 0;
    this._vecY = 0;

    const root = this.dom.root;
    root.classList.remove('hidden');
    root.classList.add('is-open');
    root.style.display = 'flex';
    root.setAttribute('aria-hidden', 'false');

    this._refreshRingRadius();
    this.point(0, 0);
    this._applyHighlight();
    if (!!pointerInteractive !== this._pointerInteractive) {
      this.setPointerInteractive(!!pointerInteractive);
    }
    return true;
  }

  /** Hides the wheel and drops transient pointer/highlight state. */
  close() {
    this._open = false;
    this._highlight = -1;
    this._expanded = -1;
    this._hideTray();
    this._releasePointerCapture();
    this._vecX = 0;
    this._vecY = 0;
    const root = this.dom.root;
    if (root) {
      root.classList.add('hidden');
      root.classList.remove('is-open');
      root.style.display = 'none';
      root.setAttribute('aria-hidden', 'true');
    }
  }

  /** @returns {boolean} Whether the wheel is currently shown. */
  isOpen() {
    return this._open;
  }

  /**
   * Refreshes the wheel in place: rebuilds the segment nodes only when their
   * count changes, otherwise patches text, icon, classes, and angles cheaply.
   * The highlight and each segment's chosen weapon follow the weapon id.
   *
   * @param {Array<object>} entries See open().
   */
  setEntries(entries) {
    const list = Array.isArray(entries) ? entries : [];
    if (list.length < 1) return;
    const highlighted = this._entries[this._highlight]?.id;
    this._entries = list;
    this._segments = wheelSegments(list);
    if (highlighted !== undefined) this._highlight = list.findIndex(entry => entry?.id === highlighted);
    this._chosen = this._segments.map(segment => this._defaultChoice(segment));
    const count = this._segments.length;
    const root = this.dom.root;
    root?.classList.toggle('is-kit', isKitLayout(list));
    root?.classList.toggle('is-grouped', this._segments.some(segment => segment.members.length > 1));
    root?.classList.toggle('is-many', count >= 7);
    root?.classList.toggle('is-few', count <= 4);
    root?.classList.toggle('is-single', count === 1);
    this.dom.ring?.style.setProperty('--vb-wheel-sector', `${360 / count}deg`);
    if (!Array.isArray(this.dom.slots) || this.dom.slots.length !== count) this._buildSlots(count);
    this._patchSlots();
    if (this._traySegment >= 0) this._renderTray(this._traySegment, { force: true });
    this._applyHighlight();
  }

  /** What each segment offers, clockwise: its caption and weapon ids (diagnostics and tests). */
  layout() {
    return this._segments.map((segment, index) => ({
      caption: segment.caption,
      ids: segment.members.map(member => this._entries[member]?.id),
      chosen: this._entries[this._chosen[index]]?.id,
    }));
  }

  /**
   * Highlights what a normalized wheel vector points at: a tray card, else the
   * segment in that direction. Flicking past the commit ring confirms at once
   * on a one-weapon segment; a segment with several weapons waits for release.
   *
   * @param {number} x Normalized vector X.
   * @param {number} y Normalized vector Y.
   * @param {{commitOutward?: boolean, absolute?: boolean}} [options] `absolute`
   *   marks a real pointer position, which is not reined in.
   * @returns {number} The resulting entry index (-1 in the dead zone).
   */
  point(x, y, { commitOutward = true, absolute = false } = {}) {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return this._highlight;
    let length = Math.hypot(x, y);
    // A finger or free cursor is where it is; only the steered cursor is reined in.
    if (!absolute && length > WHEEL_REACH) {
      x *= WHEEL_REACH / length;
      y *= WHEEL_REACH / length;
      length = WHEEL_REACH;
    }
    this._vecX = x;
    this._vecY = y;
    if (this.dom.cursor) {
      // Inside the ring the dot only marks the direction on the hub rim, so it
      // never covers a segment's icon or ammo; past the ring it is the pointer.
      const shown = length > 1 ? this._ringRadius : this._ringRadius * Math.min(1, CURSOR_RIM / (length || 1));
      this.dom.cursor.style.transform = `translate(${x * shown}px, ${y * shown}px)`;
    }

    const card = this._cardAt(x, y);
    if (card >= 0) {
      this.highlightSlot(card);
      return card;
    }
    const latched = this._traySegment >= 0 && length > TRAY_LATCH_RADIUS && this._headsForTray(x, y);
    const segment = latched ? this._traySegment : wheelSlotFromVector(x, y, this._segments.length);
    const index = segment < 0 ? -1 : this._chosen[segment] ?? -1;
    if (segment >= 0 && segment !== this._expanded) this._expanded = -1;
    this.highlightSlot(index);
    if (commitOutward && length >= WHEEL_COMMIT_RADIUS && this._entries[index]?.owned &&
        this._segments[segment]?.members.length === 1) {
      this._pick(index);
    }
    return index;
  }

  /**
   * Moves the highlight by a relative step. While the pointer rests on a
   * category it cycles that category's weapons; otherwise it walks the whole
   * wheel clockwise, wrapping. A -1 base is the first weapon.
   *
   * @param {number} delta Signed step (usually +-1).
   * @returns {number} The new entry index, or -1 when there is nothing to step.
   */
  stepHighlight(delta) {
    const order = this._segments.flatMap(segment => segment.members);
    if (order.length < 2) return -1;
    const segment = this._segmentOf(this._highlight);
    const pointed = Math.hypot(this._vecX, this._vecY) >= WHEEL_DEAD_ZONE;
    const ring = pointed && segment >= 0 && this._segments[segment].members.length > 1
      ? this._segments[segment].members : order;
    const base = Math.max(0, ring.indexOf(this._highlight));
    const next = ring[(((base + delta) % ring.length) + ring.length) % ring.length];
    this.highlightSlot(next);
    return next;
  }

  /**
   * Sets the highlighted entry. Out-of-range indices collapse to -1 (none).
   *
   * @param {number} slot Entry index or -1.
   */
  highlightSlot(slot) {
    if (slot === this._highlight) return;
    this._highlight = slot;
    const segment = this._segmentOf(slot);
    if (segment >= 0) {
      const id = this._entries[slot]?.id;
      this._chosen[segment] = slot;
      this._chosenNow.set(this._segments[segment].key, id);
      if (this._segments[segment].members.length > 1) {
        this._memory.set(this._segments[segment].group, id);
        this._patchSlot(segment);
      }
    }
    this._applyHighlight();
  }

  /** @returns {number} Highlighted entry index, or -1 when none. */
  highlightedSlot() {
    return this._highlight;
  }

  /**
   * Visible ring radius in pixels, shared by locked and unlocked mouse input.
   * The session asks every frame, so a rotated or resized screen also re-places
   * the open tray here.
   */
  radius() {
    this._refreshRingRadius();
    if (this._traySegment >= 0 && typeof window !== 'undefined' &&
        this._trayViewport !== `${window.innerWidth}x${window.innerHeight}`) {
      this._placeTray(this._traySegment);
    }
    return this._ringRadius;
  }

  /**
   * Toggles the touch pointer path: pointer capture on the root, move maps to
   * point() against the ring, release picks the highlighted slot or cancels.
   *
   * @param {boolean} enabled
   */
  setPointerInteractive(enabled) {
    this._pointerInteractive = !!enabled;
    if (!this._pointerInteractive) this._pointerId = null;
  }

  /**
   * Frame-driven state forwarder with cheap diffing: unchanged fields are
   * skipped. `setHighlight` accepts either an explicit slot override (number)
   * or a change-listener callback invoked with the current highlight.
   *
   * @param {{open?: boolean, entries?: Array, x?: number, y?: number, dx?: number, dy?: number,
   *   highlight?: number, step?: number, setHighlight?: number|Function,
   *   pointerInteractive?: boolean, canMovePointer?: Function}} [state]
   */
  setState(state = {}) {
    const { open, entries, x, y, dx = 0, dy = 0, highlight, step, setHighlight, pointerInteractive, canMovePointer } = state;

    if (canMovePointer !== undefined) this._canMovePointer = canMovePointer;

    if (entries !== undefined) {
      this.ensure();
      const sig = _entriesSignature(entries);
      if (sig !== this._entriesSig) {
        this._entriesSig = sig;
        this.setEntries(entries);
      }
    }

    if (open !== undefined) {
      if (open && !this._open) this.open(this._entries);
      else if (!open && this._open) this.close();
    }

    if (highlight !== undefined && highlight !== this._highlight) {
      this.highlightSlot(highlight);
    }
    if (setHighlight !== undefined) {
      if (typeof setHighlight === 'function') setHighlight(this._highlight);
      else if (setHighlight !== null) this.highlightSlot(setHighlight);
    }
    if (step) this.stepHighlight(step);
    if (x !== undefined || y !== undefined || dx || dy) {
      const px = (x === undefined ? this._vecX : x) + dx;
      const py = (y === undefined ? this._vecY : y) + dy;
      if (px !== this._vecX || py !== this._vecY) this.point(px, py);
    }
    if (pointerInteractive !== undefined && !!pointerInteractive !== this._pointerInteractive) {
      this.setPointerInteractive(!!pointerInteractive);
    }
  }

  /**
   * Closes the wheel and fires the guarded onCancel callback. Used by the HUD
   * facade's requestWheelCancel().
   *
   * @returns {boolean} True when a cancel was dispatched.
   */
  requestCancel() {
    if (!this._open) return false;
    this.close();
    const onCancel = this._callbacks?.onCancel ?? this.host?.onCancel;
    if (typeof onCancel === 'function') onCancel();
    return true;
  }

  /** Tears down listeners and owned DOM; the controller is reusable-free after this. */
  dispose() {
    const root = this.dom.root;
    if (this._pointerHandlers && root) {
      root.removeEventListener('pointerdown', this._pointerHandlers.down);
      root.removeEventListener('pointermove', this._pointerHandlers.move);
      root.removeEventListener('pointerup', this._pointerHandlers.up);
      root.removeEventListener('pointercancel', this._pointerHandlers.cancel);
    }
    this._pointerHandlers = null;

    this.close();
    if (root) {
      if (this._ownsRoot) root.remove();
      else root.innerHTML = '';
    }

    this.dom = {};
    this._callbacks = null;
    this._entries = [];
    this._entriesSig = '';
    this._segments = [];
    this._chosen = [];
    this._chosenNow.clear();
    this._memory.clear();
    this._highlight = -1;
    this._open = false;
    this._ownsRoot = false;
    this._pointerInteractive = false;
    this._canMovePointer = null;
    this._pointerId = null;
  }

  /** Segment index holding entry `index`, or -1. @private */
  _segmentOf(index) {
    return this._segments.findIndex(segment => segment.members.includes(index));
  }

  /**
   * The weapon a segment offers: the one chosen during this opening, else the
   * equipped one, else the last one taken from this category, else the first
   * with ammunition.
   *
   * @private
   */
  _defaultChoice({ key, group, members }) {
    const list = this._entries;
    const byId = id => (id === undefined ? undefined : members.find(index => list[index]?.id === id));
    return byId(this._chosenNow.get(key))
      ?? members.find(index => list[index]?.current)
      ?? byId(this._memory.get(group))
      ?? members.find(index => !list[index]?.empty)
      ?? members[0];
  }

  /**
   * Builds fresh segment + separator nodes (segment count changed).
   *
   * @param {number} count Segment count.
   * @private
   */
  _buildSlots(count) {
    const ring = this.dom.ring;
    if (!ring) return;

    for (const item of this.dom.slots || []) item.node?.remove();
    for (const node of this.dom.ticks || []) node.remove?.();
    this.dom.slots = [];
    this.dom.ticks = [];

    for (let index = 0; index < count; index += 1) {
      // Separator on the segment's clockwise boundary; a lone segment has none.
      if (count > 1) {
        const tick = el('span', 'vb-wheel-tick', null);
        ring.insertBefore(tick, this.dom.hub);
        this.dom.ticks.push(tick);
      }
      const node = el('div', 'vb-wheel-slot', null);
      const role = el('div', 'vb-wheel-role', node);
      const pips = el('div', 'vb-wheel-pips', node);
      const item = _weaponNodes(node);
      ring.insertBefore(node, this.dom.hub);
      this.dom.slots.push({ ...item, role, pips });
    }
  }

  /** Cheap per-segment refresh of text, icon, angle and state classes. @private */
  _patchSlots() {
    for (let index = 0; index < this._segments.length; index += 1) this._patchSlot(index);
  }

  /** @private */
  _patchSlot(index) {
    const item = this.dom.slots?.[index];
    const segment = this._segments[index];
    if (!item || !segment) return;
    const entry = this._entries[this._chosen[index]];
    const angle = `${wheelAngleForSlot(index, this._segments.length)}deg`;
    for (const node of [item.node, this.dom.ticks?.[index]]) {
      if (node && node.style.getPropertyValue('--vb-wheel-angle') !== angle) {
        node.style.setProperty('--vb-wheel-angle', angle);
      }
    }
    _setText(item.role, segment.caption);
    _patchWeapon(item, entry);

    const members = segment.members.length > 1 ? segment.members : [];
    while (item.pips.children.length > members.length) item.pips.children[item.pips.children.length - 1].remove();
    while (item.pips.children.length < members.length) el('i', '', item.pips);
    members.forEach((member, at) => {
      const pip = item.pips.children[at];
      pip.classList.toggle('is-chosen', member === this._chosen[index]);
      pip.classList.toggle('is-current', !!this._entries[member]?.current);
    });

    const group = segment.members.map(member => this._entries[member]?.id).join(' ');
    if (item.node.dataset.members !== group) item.node.dataset.members = group;
    item.node.setAttribute('aria-label', [segment.caption, entry?.name, entry?.owned ? wheelAmmoLabel(entry) : 'locked',
      entry?.current ? 'equipped' : '', members.length ? `${members.length} weapons` : ''].filter(Boolean).join(', '));
  }

  /**
   * Applies the current highlight to segment and card classes, the tray and the
   * hub. An out-of-range _highlight collapses to -1.
   *
   * @private
   */
  _applyHighlight() {
    const count = this._entries.length;
    if (!Number.isInteger(this._highlight) || this._highlight < 0 || this._highlight >= count) {
      this._highlight = -1;
    }
    const segment = this._segmentOf(this._highlight);
    const slots = this.dom.slots || [];
    for (let index = 0; index < slots.length; index += 1) {
      slots[index].node.classList.toggle('is-hl', index === segment);
    }
    const wedge = this.dom.wedge;
    if (wedge) {
      wedge.classList.toggle('is-on', segment >= 0);
      if (segment >= 0) {
        // CSS conic angles start at the top and grow clockwise, like the segments.
        wedge.style.setProperty('--vb-wheel-hl', `${(360 * segment) / this._segments.length}deg`);
      }
    }
    // A tapped-open tray survives the thumb crossing the centre; hovering does not.
    const tray = segment >= 0 ? segment : this._expanded;
    if (this._segments[tray]?.members.length > 1) this._renderTray(tray);
    else this._hideTray();
    for (const card of this.dom.cards || []) card.node.classList.toggle('is-hl', card.index === this._highlight);
    this._syncHub();
  }

  /** @private */
  _hideTray() {
    this._traySegment = -1;
    this.dom.tray?.classList.add('hidden');
  }

  /** Cards for every weapon of segment `index`, placed beside the ring. @private */
  _renderTray(index, { force = false } = {}) {
    const tray = this.dom.tray;
    const members = this._segments[index]?.members;
    if (!tray || !members || members.length < 2) {
      this._hideTray();
      return;
    }
    if (this._traySegment === index && !force) return;
    while (this.dom.cards.length > members.length) this.dom.cards.pop().node.remove();
    while (this.dom.cards.length < members.length) {
      const node = el('div', 'vb-wheel-card', tray);
      const card = _weaponNodes(node);
      this.dom.cards.push({ ...card, index: -1 });
    }
    members.forEach((member, at) => {
      const card = this.dom.cards[at];
      card.index = member;
      _patchWeapon(card, this._entries[member]);
      card.node.classList.toggle('is-hl', member === this._highlight);
    });
    this._traySegment = index;
    tray.classList.remove('hidden');
    this._placeTray(index);
  }

  /**
   * Puts the tray on the segment's side of the ring: a column left or right of
   * it, or a line above or below (top and bottom segments, and portrait
   * screens). The first side where the cards clear both ring and screen edge
   * wins; cards narrow, stack or wrap to get there.
   *
   * @private
   */
  _placeTray(index) {
    const tray = this.dom.tray;
    const count = this._segments.length;
    const center = (360 * index) / count;
    const angle = wheelAngleForSlot(index, count) * Math.PI / 180;
    const cos = Math.cos(angle), sin = Math.sin(angle);
    const rect = this.dom.ring?.getBoundingClientRect?.();
    const width = typeof window === 'undefined' ? 0 : window.innerWidth;
    const height = typeof window === 'undefined' ? 0 : window.innerHeight;
    this._traySpan = null;
    this._trayViewport = `${width}x${height}`;
    if (!rect?.width || !width) return;

    const vertical = sin < -0.1 ? 'above' : 'below';
    const sideways = cos < -0.3 ? 'left' : 'right';
    const sides = height > width ? [vertical, vertical === 'above' ? 'below' : 'above']
      : Math.abs(cos) < 0.3 ? [vertical, 'right', 'left'] : [sideways, vertical];
    const edge = this._safeEdges();
    const span = width - edge.left - edge.right;
    const room = {
      left: rect.left - TRAY_GAP - edge.left,
      right: width - edge.right - rect.right - TRAY_GAP,
      above: rect.top - TRAY_GAP - edge.top,
      below: height - edge.bottom - rect.bottom - TRAY_GAP,
    };
    let side = sides.find(candidate => this._fitTray(candidate, room[candidate], span, height));
    if (!side) {
      // No side is clear on a tiny screen: overlap the ring's edge, not its middle.
      side = height > width ? vertical : sideways;
      this._fitTray(side, room[side], span, height);
    }

    const R = rect.width / 2, cx = rect.left + R, cy = rect.top + R;
    const w = tray.offsetWidth || 0, h = tray.offsetHeight || 0;
    let left = side === 'right' ? rect.right + TRAY_GAP : side === 'left' ? rect.left - TRAY_GAP - w : cx - w / 2;
    let top = side === 'above' ? rect.top - TRAY_GAP - h : side === 'below' ? rect.bottom + TRAY_GAP : cy + sin * R * 0.7 - h / 2;
    left = Math.round(Math.min(Math.max(edge.left, left), Math.max(edge.left, width - w - edge.right)));
    top = Math.round(Math.min(Math.max(edge.top, top), Math.max(edge.top, height - h - edge.bottom)));
    tray.style.left = `${left}px`;
    tray.style.top = `${top}px`;

    // From the segment's own sector round to the furthest card corner.
    let from = -180 / count, to = 180 / count;
    for (const [x, y] of [[left, top], [left + w, top], [left, top + h], [left + w, top + h]]) {
      const delta = wrapDegrees(wheelDegrees(x - cx, y - cy) - center);
      from = Math.min(from, delta);
      to = Math.max(to, delta);
    }
    this._traySpan = { center, from, to };
  }

  /**
   * Sizes the cards for one side of the ring.
   *
   * @returns {boolean} Whether they then clear the ring and the screen edges.
   * @private
   */
  _fitTray(side, room, span, height) {
    const tray = this.dom.tray;
    const line = side === 'above' || side === 'below';
    tray.classList.toggle('is-row', line);
    tray.classList.remove('is-narrow');
    if (line) {
      // As many cards per line as stay legible; the rest wrap.
      const cards = this.dom.cards.length;
      const widthFor = n => Math.floor((span - TRAY_GAP * (n - 1)) / n);
      let perLine = cards;
      while (perLine > 2 && widthFor(perLine) < TRAY_MIN_LINE_CARD) perLine -= 1;
      tray.style.setProperty('--vb-card-w', `${widthFor(perLine)}px`);
      tray.style.maxWidth = `${span}px`;
      // Two lines on a short screen: flatten the cards.
      if ((tray.offsetHeight || 0) > room) tray.classList.add('is-narrow');
      return (tray.offsetHeight || 0) <= room;
    }
    tray.style.setProperty('--vb-card-w', `${Math.max(TRAY_MIN_SIDE_CARD, Math.floor(room))}px`);
    tray.style.maxWidth = '';
    // Art beside the figures needs more room than art above them.
    if (this.dom.cards.some(card => card.node.scrollWidth > card.node.clientWidth)) tray.classList.add('is-narrow');
    return room >= TRAY_MIN_SIDE_CARD && (tray.offsetHeight || 0) <= height - 2 * TRAY_EDGE;
  }

  /** Margins to keep from the viewport edges: the root's safe-area padding. @private */
  _safeEdges() {
    const style = this.dom.root && typeof getComputedStyle === 'function' ? getComputedStyle(this.dom.root) : null;
    const edge = side => Math.max(TRAY_EDGE, parseFloat(style?.[`padding${side}`]) || 0);
    return { left: edge('Left'), top: edge('Top'), right: edge('Right'), bottom: edge('Bottom') };
  }

  /** Whether a vector lies between the pointed segment and the open tray's cards. @private */
  _headsForTray(x, y) {
    const span = this._traySpan;
    if (!span) return false;
    const delta = wrapDegrees(wheelDegrees(x, y) - span.center);
    return delta >= span.from && delta <= span.to;
  }

  /** Entry index of the tray card under a wheel vector, or -1. @private */
  _cardAt(x, y) {
    if (this._traySegment < 0) return -1;
    const rect = this.dom.ring?.getBoundingClientRect?.();
    if (!rect?.width) return -1;
    const px = rect.left + rect.width / 2 * (1 + x);
    const py = rect.top + rect.width / 2 * (1 + y);
    for (const card of this.dom.cards) {
      const box = card.node.getBoundingClientRect?.();
      if (box?.width && px >= box.left && px <= box.right && py >= box.top && py <= box.bottom) return card.index;
    }
    return -1;
  }

  /**
   * Renders the hub: the highlighted weapon with its ammunition and how to
   * confirm it, or the idle prompt.
   *
   * @private
   */
  _syncHub() {
    const dom = this.dom;
    if (!dom.hub) return;
    const entry = this._highlight >= 0 ? this._entries[this._highlight] : null;
    const touch = touchMode();
    const wheelKey = bindingLabel('weaponWheel');
    dom.hub.classList.toggle('is-idle', !entry);
    dom.hub.classList.toggle('is-empty', !!entry?.empty);
    _setImage(dom.hubIcon, entry);
    _setAmmo(dom.hubAmmo, entry ? wheelAmmoLabel(entry) : '');
    if (!entry) {
      _setText(dom.hubName, touch ? 'PICK A WEAPON' : 'MOVE TO SELECT');
      _setText(dom.hubCls, '');
      _setText(dom.hubHint, touch ? 'TAP OR DRAG\nCENTRE CANCELS' : `FLICK OR RELEASE ${wheelKey}\nESC CANCEL`);
      return;
    }
    const locked = !entry.owned;
    const kit = isKitLayout(this._entries);
    const segment = this._segmentOf(this._highlight);
    const several = this._segments[segment]?.members.length > 1;
    _setText(dom.hubName, entry.name || '');
    _setText(dom.hubCls, locked ? 'LOCKED · NOT OWNED' : entry.empty ? 'NO AMMO' : kit ? (entry.current ? 'EQUIPPED' : '') : entry.cls || '');
    // A deployable's readout is its verb (PLACE, LAUNCH): it is not drawn.
    const verb = entry.deployable ? entry.ammo : 'EQUIP';
    let hint;
    if (locked) hint = touch ? 'CENTRE CANCELS' : 'ESC CANCEL';
    else if (touch) {
      hint = !several ? `LIFT TO ${verb}` : this._expanded === segment ? 'TAP A WEAPON\nCENTRE CANCELS' : 'LIFT TO SEE ALL';
    } else {
      // Click and the pad trigger confirm as well as letting the wheel key go.
      hint = several ? `SCROLL · NEXT IN GROUP\nRELEASE ${wheelKey} · CLICK · RT`
        : `RELEASE ${wheelKey} TO ${verb}\nOR CLICK / RT · ESC CANCEL`;
    }
    _setText(dom.hubHint, hint);
  }

  /** Re-measures the ring radius used to normalize pointer deltas. @private */
  _refreshRingRadius() {
    const ring = this.dom.ring;
    if (!ring || typeof ring.getBoundingClientRect !== 'function') {
      this._ringRadius = 1;
      return;
    }
    const rect = ring.getBoundingClientRect();
    this._ringRadius = rect.width > 0 ? rect.width / 2 : 1;
  }

  /**
   * Converts a pointer event into a normalized wheel vector centered on the
   * ring, scaled so one ring radius == 1.
   *
   * @param {PointerEvent} event
   * @returns {{x: number, y: number}}
   * @private
   */
  _pointerVector(event) {
    const ring = this.dom.ring;
    if (!ring || !Number.isFinite(event.clientX)) return { x: 0, y: 0 };
    const rect = ring.getBoundingClientRect();
    const radius = this._ringRadius = Math.max(rect.width / 2, 1);
    return {
      x: (event.clientX - (rect.left + rect.width / 2)) / radius,
      y: (event.clientY - (rect.top + rect.height / 2)) / radius,
    };
  }

  /** Registers the root pointer listeners once (guarded by the flag). @private */
  _attachPointerHandlers() {
    if (this._pointerHandlers || typeof document === 'undefined') return;
    const root = this.dom.root;
    const handlers = {
      down: (event) => this._onPointerDown(event),
      move: (event) => this._onPointerMove(event),
      up: (event) => this._onPointerUp(event),
      cancel: (event) => this._onPointerCancel(event),
    };
    root.addEventListener('pointerdown', handlers.down);
    root.addEventListener('pointermove', handlers.move);
    root.addEventListener('pointerup', handlers.up);
    root.addEventListener('pointercancel', handlers.cancel);
    this._pointerHandlers = handlers;
  }

  /**
   * Pointer down: capture and start aiming from wherever the finger landed.
   *
   * @param {PointerEvent} event
   * @private
   */
  _onPointerDown(event) {
    if (!this._pointerInteractive || !this._open || document.pointerLockElement || event.button > 0) return;
    if (this._canMovePointer && !this._canMovePointer()) return;
    event.preventDefault();
    this._pointerId = event.pointerId;
    this._refreshRingRadius();
    const vec = this._pointerVector(event);
    this.point(vec.x, vec.y, { commitOutward: false, absolute: true });
    try {
      this.dom.root.setPointerCapture(event.pointerId);
    } catch (_) { /* capture is best-effort */ }
  }

  /**
   * Pointer move: aim the highlight (only for the captured pointer).
   *
   * @param {PointerEvent} event
   * @private
   */
  _onPointerMove(event) {
    if (!this._pointerInteractive || !this._open || document.pointerLockElement) return;
    // A wheel-key release is queued before the frame closes us. Preserve that highlight
    // even if another absolute pointer event arrives before the frame runs.
    if (this._canMovePointer && !this._canMovePointer()) return;
    if (event.pointerType !== 'mouse' && event.pointerId !== this._pointerId) return;
    const vec = this._pointerVector(event);
    this.point(vec.x, vec.y, { absolute: true });
  }

  /**
   * Pointer up: pick the card or highlighted weapon, or cancel when nothing is
   * selected. A finger lifted on a category first opens its tray and leaves the
   * wheel up; the next tap takes a card (or the category's weapon again).
   *
   * @param {PointerEvent} event
   * @private
   */
  _onPointerUp(event) {
    if (!this._pointerInteractive || !this._open || event.pointerId !== this._pointerId) return;
    if (this._canMovePointer && !this._canMovePointer()) return;
    const vec = this._pointerVector(event);
    const card = this._cardAt(vec.x, vec.y);
    this.point(vec.x, vec.y, { commitOutward: false, absolute: true });
    this._releasePointerCapture();
    if (card >= 0) {
      this._pick(card);
      return;
    }
    if (this._highlight < 0) {
      this._cancel();
      return;
    }
    const segment = this._segmentOf(this._highlight);
    const touch = !!event.pointerType && event.pointerType !== 'mouse';
    if (touch && this._segments[segment]?.members.length > 1 &&
        (this._expanded !== segment || Math.hypot(vec.x, vec.y) > TRAY_LATCH_RADIUS)) {
      this._expanded = segment;
      this._syncHub();
      return;
    }
    this._pick(this._highlight);
  }

  /**
   * Pointer cancel: drop the capture without picking or cancelling.
   *
   * @param {PointerEvent} event
   * @private
   */
  _onPointerCancel(event) {
    if (event.pointerId !== this._pointerId) return;
    this._releasePointerCapture();
  }

  /** Release capture on every close path, including an outward drag. @private */
  _releasePointerCapture() {
    const pointerId = this._pointerId;
    this._pointerId = null;
    if (pointerId === null) return;
    try {
      this.dom.root?.releasePointerCapture(pointerId);
    } catch (_) { /* release is best-effort */ }
  }

  /**
   * Fires the guarded onPick callback (host or setup-provided).
   *
   * @param {number} slot
   * @private
   */
  _pick(slot) {
    const onPick = this._callbacks?.onPick ?? this.host?.onPick;
    if (this._open && typeof onPick === 'function') onPick(slot);
  }

  /** Fires the guarded onCancel callback (host or setup-provided). @private */
  _cancel() {
    const onCancel = this._callbacks?.onCancel ?? this.host?.onCancel;
    if (this._open && typeof onCancel === 'function') onCancel();
  }
}
