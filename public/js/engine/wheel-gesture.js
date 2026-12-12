// One physical gesture spans the gap between device events and the HUD's next
// frame. Ownership starts on press. The first release, slot or cancel freezes
// the selection, including any motion already queued for that frame.
export const WHEEL_VECTOR_RADIUS_PX = 90;

const radiusOf = radius => Number.isFinite(radius) && radius > 0 ? radius : WHEEL_VECTOR_RADIUS_PX;

export class WheelGesture {
  constructor() {
    this.changes = [];
    this.reset();
  }

  reset() {
    this.source = null;
    this.requested = false;
    this.open = false;
    this.decision = null;
    this.previousStick = null;
    this.changes.length = 0;
  }

  get active() { return this.source !== null; }
  get closing() { return this.decision !== null; }

  request(source) {
    if (this.active) return false;
    this.source = source;
    this.requested = true;
    return true;
  }

  takeRequest() {
    const request = this.requested;
    this.requested = false;
    return request;
  }

  accept() {
    this.source ??= 'key';
    this.requested = false;
    this.open = true;
  }

  finish(decision) {
    if (this.active && !this.closing) this.decision = decision;
  }

  takeDecision(decision) {
    if (this.decision !== decision) return false;
    this.decision = null;
    return true;
  }

  takeSlot() {
    if (!Number.isInteger(this.decision)) return null;
    const slot = this.decision;
    this.decision = null;
    return slot;
  }

  // Merge only adjacent events of the same kind. A scroll following motion
  // applies within the new category even if both land before the first frame.
  move(dx, dy) {
    if (!this.active || this.closing || !(dx || dy) || !Number.isFinite(dx + dy)) return;
    const last = this.changes.at(-1);
    if (last?.source === 'locked-mouse') {
      last.dx += dx;
      last.dy += dy;
    } else this.changes.push({ source: 'locked-mouse', dx, dy });
  }

  point(clientX, clientY) {
    if (!this.active || this.open || this.closing || !Number.isFinite(clientX + clientY)) return;
    const last = this.changes.at(-1);
    if (last?.source === 'mouse') {
      last.clientX = clientX;
      last.clientY = clientY;
    } else this.changes.push({ source: 'mouse', clientX, clientY });
  }

  stick(x, y) {
    if (!this.active || this.closing) return;
    if (!(x || y)) {
      this.previousStick = null;
      return;
    }
    // Holding the stick still must not undo a D-pad step. Once centred, the
    // same direction becomes a fresh gesture. Ignore small angular jitter.
    if (this.previousStick && Math.hypot(x - this.previousStick.dx, y - this.previousStick.dy) < 0.03) return;
    const last = this.changes.at(-1);
    if (last?.source === 'gamepad') {
      last.dx = x;
      last.dy = y;
    } else this.changes.push({ source: 'gamepad', dx: x, dy: y });
  }

  step(step) {
    if (!this.active || this.closing || !step) return;
    const last = this.changes.at(-1);
    if (last?.step) last.step += step;
    else this.changes.push({ step });
  }

  takeChanges(radiusPx) {
    if (!this.changes.length) return null;
    const batch = this.changes;
    this.changes = [];
    for (const change of batch) {
      // Only a relative pointer reports raw pixels. A stick reports an
      // absolute direction, independent of resolution and polling frequency.
      if (change.source === 'gamepad') this.previousStick = change;
      if (change.source !== 'locked-mouse') continue;
      change.dx /= radiusOf(radiusPx);
      change.dy /= radiusOf(radiusPx);
    }
    return batch;
  }

  // Individual readers for callers that only consume steps or relative look.
  takeSteps() {
    let steps = 0;
    this.changes = this.changes.filter(change => {
      if (change.step == null) return true;
      steps += change.step;
      return false;
    });
    return steps;
  }

  takeVector(radiusPx) {
    let x = 0, y = 0;
    this.changes = this.changes.filter(change => {
      if (change.source === 'gamepad') { x = change.dx; y = change.dy; }
      else if (change.source === 'locked-mouse') {
        x += change.dx / radiusOf(radiusPx);
        y += change.dy / radiusOf(radiusPx);
      } else return true;
      return false;
    });
    return { x, y };
  }
}
