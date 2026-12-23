/**
 * Controller navigation for a plain form dialog: D-pad or left stick up and down moves the focus, left and right
 * changes a slider, a choice or a tab, A presses, B and Start close. Runs only while the dialog is open.
 */
const HOLD_MS = 380, REPEAT_MS = 90;
const FIELDS = 'button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea, summary, a[href]';

export class PadFocus {
  constructor(root, close, { now = () => performance.now(), frame = fn => requestAnimationFrame(fn), pads = () => navigator.getGamepads?.() } = {}) {
    Object.assign(this, { root, close, now, frame, pads });
    this.running = false;
  }

  start() {
    this.held = null;
    if (this.running) return;
    this.running = true;
    this.pending = this.frame(() => this._tick());
  }

  stop() {
    if (this.running) globalThis.cancelAnimationFrame?.(this.pending);
    this.running = false;
  }

  _tick() {
    if (!this.running) return;
    this.poll();
    if (this.running) this.pending = this.frame(() => this._tick());
  }

  poll() {
    const pad = Array.from(this.pads() || []).find(entry => entry?.connected);
    if (!pad) { this.held = null; return; }
    const button = index => !!pad.buttons[index]?.pressed, [x = 0, y = 0] = pad.axes;
    const side = Math.abs(x) > Math.abs(y);
    const down = { up: button(12) || (!side && y < -0.6), down: button(13) || (!side && y > 0.6),
      left: button(14) || (side && x < -0.6), right: button(15) || (side && x > 0.6), press: button(0), back: button(1) || button(9) };
    const now = this.now(), before = this.held;
    this.held = {};
    for (const key of Object.keys(down)) this.held[key] = down[key] ? before?.[key] || (before ? now + HOLD_MS : Infinity) : 0;
    // What is still held from opening the dialog counts only after it was let go.
    if (!before) return;
    const fires = key => {
      if (!down[key]) return false;
      if (!before[key]) return true;
      if (key === 'press' || key === 'back' || now < before[key]) return false;
      this.held[key] = now + REPEAT_MS;
      return true;
    };
    if (fires('back')) { this.close(); return; }
    if (fires('press')) { this._press(); return; }
    if (fires('up')) this._move(-1); else if (fires('down')) this._move(1);
    else if (fires('left')) this._turn(-1); else if (fires('right')) this._turn(1);
  }

  _focused() {
    const node = this.root.ownerDocument.activeElement;
    return node && this.root.contains(node) ? node : null;
  }

  _press() {
    const node = this._focused();
    if (node && (node.tagName !== 'INPUT' || node.type === 'checkbox')) node.click();
  }

  _move(by) {
    // One stop for a row of tabs, as with the Tab key.
    const nodes = [...this.root.querySelectorAll(FIELDS)].filter(node => node.tabIndex >= 0 && node.getClientRects().length);
    const at = nodes.indexOf(this._focused());
    const next = nodes[at < 0 ? 0 : (at + by + nodes.length) % nodes.length];
    next?.focus();
    next?.scrollIntoView?.({ block: 'nearest' });
  }

  _turn(by) {
    const node = this._focused(), Event = this.root.ownerDocument.defaultView?.Event ?? globalThis.Event;
    if (node?.type === 'range') {
      const step = Number(node.step) || 1, span = Number(node.max) - Number(node.min);
      node.value = String(Number(node.value) + by * Math.max(1, Math.round(span / 20 / step)) * step);
      node.dispatchEvent(new Event('input', { bubbles: true }));
    } else if (node?.tagName === 'SELECT') {
      const values = [...node.querySelectorAll('option:not(:disabled)')].map(option => option.value);
      const next = values[values.indexOf(node.value) + by];
      if (next === undefined) return;
      node.value = next;
      node.dispatchEvent(new Event('change', { bubbles: true }));
    } else if (node?.getAttribute?.('role') === 'tab') {
      const tabs = [...node.parentNode.children], next = tabs[(tabs.indexOf(node) + by + tabs.length) % tabs.length];
      next.click();
      next.focus();
    } else this._move(by);
  }
}
