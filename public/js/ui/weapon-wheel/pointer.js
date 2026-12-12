// The root alone captures pointer events. Changes to cards or the highlighted
// tile never move ownership to a different DOM node halfway through a drag.
export class WheelPointer {
  constructor(root, controller) {
    this.root = root;
    this.controller = controller;
    this.owner = null;
    this.enabled = false;
    this.handlers = {
      pointerdown: event => this.down(event),
      pointermove: event => this.move(event),
      pointerup: event => this.up(event),
      pointercancel: event => this.cancel(event),
      lostpointercapture: event => this.cancel(event),
      contextmenu: event => event.preventDefault(),
    };
    for (const [type, fn] of Object.entries(this.handlers)) root.addEventListener(type, fn);
  }

  allowed() {
    return this.enabled && this.controller.isOpen() && !document.pointerLockElement &&
      this.controller.canMovePointer?.() !== false;
  }

  down(event) {
    if (this.owner !== null || !this.allowed()) return;
    if (event.button > 0) {
      // Unlocked right and middle clicks never reach the canvas input handler.
      if (event.button === 1 || event.button === 2) {
        event.preventDefault();
        this.controller.requestCancel();
      }
      return;
    }
    event.preventDefault();
    this.owner = event.pointerId;
    this.touch = event.pointerType !== 'mouse';
    this.controller.pointerAt(event, this.touch);
    try { this.root.setPointerCapture(this.owner); } catch { /* detached pointer */ }
  }

  move(event) {
    if (this.owner !== null ? this.owner !== event.pointerId : event.pointerType !== 'mouse') return;
    if (this.allowed()) this.controller.pointerAt(event, event.pointerType !== 'mouse');
  }

  up(event) {
    if (event.pointerId !== this.owner) return;
    const touch = this.touch;
    this.release();
    // A queued key-up freezes the choice immediately, before the next tick.
    if (this.allowed()) this.controller.pointerAt(event, touch, true);
  }

  cancel(event) {
    if (event.pointerId !== this.owner) return;
    this.release();
    if (this.allowed()) this.controller.requestCancel();
  }

  release() {
    const id = this.owner;
    if (id === null) return;
    this.owner = null;
    try { this.root.releasePointerCapture(id); } catch { /* already released */ }
  }

  dispose() {
    this.release();
    for (const [type, fn] of Object.entries(this.handlers)) this.root.removeEventListener(type, fn);
  }
}
