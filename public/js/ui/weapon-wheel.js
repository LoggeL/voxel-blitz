// HUD facade. The session owns eligibility and equipment changes. This overlay
// previews entries, reports indices into the displayed roster and never equips.
import { el } from './hud-support.js';
import { WheelSelection, sameEntries } from './weapon-wheel/selection.js';
import { WheelView } from './weapon-wheel/view.js';
import { WheelPointer } from './weapon-wheel/pointer.js';
import { overTile } from './weapon-wheel/geometry.js';

export { WHEEL_DEAD_ZONE, WHEEL_COMMIT_RADIUS, wheelAngleForSlot, wheelSlotFromVector } from './weapon-wheel/geometry.js';
export { WHEEL_SEGMENT_LIMIT, wheelSegments } from './weapon-wheel/selection.js';

export class WeaponWheelController {
  constructor(host = {}) {
    this.host = host;
    this.dom = {};
    this.model = new WheelSelection();
    this.callbacks = null;
    this.opened = false;
    this.pointer = null;
    this.canMovePointer = null;
    this.onResize = () => {
      if (!this.opened) return;
      const { cx, cy, radius } = this.dom.frame;
      this.dom.resize(this.model);
      const next = this.dom.frame;
      if (this.pointer.owner !== null && (cx !== next.cx || cy !== next.cy || radius !== next.radius)) {
        this.requestCancel();
        return;
      }
      this.dom.moveCursor(this.model, this.relative);
    };
  }

  ensure() {
    if (this.dom.root) return this.dom.root;
    const existing = document.getElementById('weapon-wheel');
    const root = existing || el('div', 'hidden', document.body, 'weapon-wheel');
    this.ownsRoot = !existing;
    this.dom = new WheelView(root);
    this.pointer = new WheelPointer(root, this);
    return root;
  }

  setup({ onPick, onCancel } = {}) {
    this.callbacks = { onPick, onCancel };
    this.ensure();
  }

  open(entries, { pointerInteractive = false, source, canMovePointer } = {}) {
    if (!Array.isArray(entries) || !entries.length) return false;
    this.ensure();
    if (this.opened) this.close();
    this.opened = true;
    this.source = source || (document.documentElement?.classList.contains('vb-touch-mode') ? 'touch' : 'key');
    this.device = this.source;
    this.relative = false;
    this.canMovePointer = canMovePointer;
    this.setPointerInteractive(pointerInteractive);
    this.model.reset();
    this.model.update(entries);
    this.dom.show();
    this.dom.resize(this.model);
    this.dom.render(this.model, this.device, true);
    this.dom.moveCursor(this.model, false);
    window.addEventListener('resize', this.onResize);
    return true;
  }

  close(committed) {
    if (!this.opened) return;
    if (Number.isInteger(committed)) this.model.remember(committed);
    this.opened = false;
    window.removeEventListener('resize', this.onResize);
    this.setPointerInteractive(false);
    this.canMovePointer = null;
    this.model.reset();
    this.dom.hide();
  }

  isOpen() { return this.opened; }
  highlightedSlot() { return this.model.selected; }
  radius() { return this.dom.frame?.radius || 1; }

  setPointerInteractive(enabled) {
    if (!this.pointer) return;
    this.pointer.enabled = !!enabled;
    if (!enabled) this.pointer.release();
  }

  setEntries(entries) {
    if (!Array.isArray(entries) || !entries.length) {
      this.requestCancel();
      this.model.update([]);
      return;
    }
    if (sameEntries(this.model.entries, entries)) return;
    // A captured finger must never release on an item that just moved into
    // the old item's place. Ammo-only updates do not interrupt a gesture.
    if (this.pointer?.owner != null && (entries.length !== this.model.entries.length ||
      entries.some((item, i) => item.id !== this.model.entries[i].id))) {
      this.requestCancel();
      return;
    }
    const grouped = this.model.grouped;
    this.model.update(entries);
    if (!this.opened) return;
    if (grouped !== this.model.grouped) this.dom.resize(this.model);
    this.dom.render(this.model, this.device, true);
  }

  layout() {
    const { entries, segments, choices } = this.model;
    return segments.map(({ caption, members }, i) => ({
      caption, ids: members.map(index => entries[index].id), chosen: entries[choices[i]]?.id,
    }));
  }

  highlightSlot(index, device = this.device, onCard = false) {
    if (!this.opened) return;
    if (this.model.select(index, onCard) || this.device !== device) {
      this.device = device;
      this.dom.render(this.model, device);
    }
  }

  stepHighlight(delta) {
    const next = this.model.step(delta);
    if (next >= 0) this.highlightSlot(next);
    return next;
  }

  aim(x, y, options = {}) {
    if (!this.opened || !Number.isFinite(x) || !Number.isFinite(y)) return { index: this.model.selected };
    const result = this.model.aim(x, y, options, this.dom.frame, this.dom.trayFrame);
    this.relative = !options.absolute && options.device !== 'gamepad';
    this.dom.moveCursor(this.model, this.relative);
    this.highlightSlot(result.index, options.device, result.card);
    if (result.flick) this.pick(result.index);
    return result;
  }

  /** Normalized virtual cursor, including the deliberate locked mouse flick. */
  point(x, y, options) {
    return this.aim(x, y, options).index;
  }

  pointerAt(event, touch = false, released = false) {
    const { cx, cy, radius } = this.dom.frame;
    const x = (event.clientX - cx) / radius, y = (event.clientY - cy) / radius;
    const device = touch ? 'touch' : this.source === 'key' ? 'key' : 'toggle';
    const { index, card } = this.aim(x, y, { absolute: true, released, device });
    if (!released) return;
    if (!this.model.entries[index]?.owned || (!card && !overTile(x, y, this.model.segments.length))) {
      this.requestCancel();
      return;
    }
    if (touch && !card && this.model.tray >= 0 && this.model.expanded !== this.model.active) {
      this.model.expanded = this.model.active;
      this.dom.renderHub(this.model, this.device);
      return;
    }
    this.pick(index);
  }

  pick(index) {
    if (!this.opened || !this.model.entries[index]?.owned) return;
    const callback = this.callbacks?.onPick ?? this.host?.onPick;
    callback?.(index);
  }

  requestCancel() {
    if (!this.opened) return false;
    this.close();
    const callback = this.callbacks?.onCancel ?? this.host?.onCancel;
    callback?.();
    return true;
  }

  /** Process each update once. Absolute pointers, relative mouse motion and
   * a normalized stick are separate inputs, never additive to one another. */
  setState(state = {}) {
    const { open, entries, x, y, dx = 0, dy = 0, highlight, step, setHighlight, source } = state;
    if (open === false) {
      this.close(state.committed);
      return;
    }
    if (open && !this.opened) {
      this.open(entries ?? this.model.entries, state);
    } else {
      if (state.canMovePointer !== undefined) this.canMovePointer = state.canMovePointer;
      if (state.pointerInteractive !== undefined) this.setPointerInteractive(state.pointerInteractive);
      if (entries !== undefined) this.setEntries(entries);
    }
    if (!this.opened || this.pointer.owner !== null) return;
    if (highlight !== undefined) this.highlightSlot(highlight);
    if (typeof setHighlight === 'function') setHighlight(this.model.selected);
    else if (setHighlight != null) this.highlightSlot(setHighlight);
    if (step) this.stepHighlight(step);
    if (source === 'mouse' && Number.isFinite(state.clientX) && Number.isFinite(state.clientY)) {
      this.pointerAt(state);
    } else if (source === 'gamepad') {
      if (dx || dy) this.point(dx, dy, { device: 'gamepad', commitOutward: false });
    } else if (x != null || y != null || dx || dy) {
      const locked = source === 'locked-mouse';
      if (locked && !this.relative) this.model.recenter();
      const device = locked && this.source !== 'key' ? 'toggle' : this.source;
      this.point((x ?? this.model.x) + dx, (y ?? this.model.y) + dy,
        { device, commitOutward: locked || (!source && x != null && y != null) });
    }
  }

  dispose() {
    this.close();
    this.pointer?.dispose();
    if (this.ownsRoot) this.dom.root?.remove();
    else if (this.dom.root) this.dom.root.innerHTML = '';
    this.dom = {};
    this.pointer = this.callbacks = null;
    this.model = new WheelSelection();
  }
}
