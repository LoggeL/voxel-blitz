/**
 * The subtitle card of the radio. On the desktop it stands on the left above the minimap (and above
 * Conquest's order chip and squad lines that stack on it); in the touch layout the minimap is at the
 * top, so the card stands above the move stick and narrows to stay clear of the thumb buttons. A phone
 * held sideways has its lower edge free between the thumbs: the card lies there.
 */
const STYLESHEET = '/styles/invasion-radio.css';
const CALLSIGN = 'LONGWATCH ACTUAL';
const PLACE_MS = 300;
const FADE_MS = 240;

const STACK = '.vb-conquest-hud :is(.cq-minimap, .cq-order, .cq-radio, .cq-map-hint)';
const BLOCKERS = '.vb-touch-controls.is-active button, [data-inv-hotbar], .invb-card, .invb-touch-btn, .inv-relic:not([hidden])';

/**
 * Where the card goes, in CSS px: { left, bottom, width }. Rects are viewport rects { left, top, right, bottom }.
 */
export function computeSlot({ vw, vh, touch = false, height = 90, minimap = null, stack = [], stick = null, blockers = [] }) {
  let left, bottom, width;
  if (touch && vw > vh && stick) {
    const low = [stick, ...blockers].filter(r => r.bottom > vh - 10 - height && r.top < vh - 10);
    const from = Math.max(...low.filter(r => r.left < vw / 2).map(r => r.right)) + 8;
    const to = Math.min(vw - 12, ...low.filter(r => r.left >= vw / 2).map(r => r.left)) - 8;
    if (to - from >= 180) return { left: Math.round(from), bottom: 10, width: Math.round(Math.min(340, to - from)) };
  }
  if (minimap && minimap.top > vh / 2 && minimap.left < vw / 2) {
    left = Math.round(minimap.left);
    let top = minimap.top;
    for (const rect of stack) if (rect.left < vw / 2 && rect.top > vh * 0.3 && rect.top < top) top = rect.top;
    bottom = Math.round(vh - top + 10);
    width = touch ? 250 : 300;
  } else if (stick && stick.left < vw / 2) {
    left = Math.round(Math.max(8, stick.left));
    bottom = Math.round(vh - stick.top + 12);
    width = 264;
  } else {
    left = touch ? 12 : 22;
    bottom = touch ? 150 : Math.round(Math.min(340, vh * 0.45));
    width = touch ? 240 : 300;
  }
  width = Math.min(width, vw - left - 12);
  const minWidth = Math.min(184, width);
  for (let pass = 0; pass < 4; pass++) {
    let moved = false;
    for (const rect of blockers) {
      const top = vh - bottom - height, low = vh - bottom;
      if (rect.top >= low || rect.bottom <= top || rect.left >= left + width || rect.right <= left) continue;
      const beside = Math.floor(rect.left - 8 - left);
      if (beside >= minWidth) width = beside;
      else bottom = Math.round(vh - rect.top + 8);
      moved = true;
    }
    if (!moved) break;
  }
  bottom = Math.max(4, Math.min(bottom, vh - height - 8));
  return { left, bottom, width };
}

function visibleRects(doc, selector) {
  const out = [];
  for (const node of doc.querySelectorAll?.(selector) ?? []) {
    const rect = node.getBoundingClientRect?.();
    if (rect && rect.width > 0 && rect.height > 0) out.push(rect);
  }
  return out;
}

export class RadioCard {
  constructor(doc) {
    this.doc = doc?.body && doc?.createElement ? doc : null;
    this.root = null;
    this.serial = null;
    this.shownAt = 0;
    this.hideAt = null;
    this.placeAt = 0;
    this.slotKey = '';
    if (!this.doc) return;
    const make = (tag, className, parent) => {
      const node = this.doc.createElement(tag);
      if (className) node.className = className;
      parent?.appendChild(node);
      return node;
    };
    this.link = make('link', '', null);
    this.link.rel = 'stylesheet';
    this.link.href = STYLESHEET;
    (this.doc.head ?? this.doc.body).appendChild(this.link);
    this.root = make('div', 'inv-radio', null);
    this.root.hidden = true;
    this.root.dataset.tone = 'info';
    this.root.setAttribute('role', 'status');
    this.root.setAttribute('aria-live', 'polite');
    const head = make('div', 'inv-radio-head', this.root);
    const bars = make('span', 'inv-radio-bars', head);
    bars.setAttribute('aria-hidden', 'true');
    for (let i = 0; i < 4; i++) make('i', '', bars);
    this.call = make('span', 'inv-radio-call', head);
    this.call.textContent = CALLSIGN;
    this.text = make('p', 'inv-radio-text', this.root);
    this.track = make('span', 'inv-radio-time', this.root);
    this.track.setAttribute('aria-hidden', 'true');
    this.fill = make('i', '', this.track);
    this.make = make;
    this.doc.body.appendChild(this.root);
  }

  /** `message` is the line on air (queue.update) or null. Called every frame. */
  render(message, now) {
    const root = this.root;
    if (!root) return;
    const serial = message ? message.serial : null;
    if (serial !== this.serial) {
      this.serial = serial;
      if (message) {
        this.text.textContent = message.text;
        this.call.textContent = message.call ?? CALLSIGN;
        root.dataset.tone = message.tone;
        root.style.setProperty('--inv-radio-ms', `${message.duration}ms`);
        // A new element restarts the countdown animation.
        this.fill.remove();
        this.fill = this.make('i', '', this.track);
        root.hidden = false;
        root.classList.remove('is-in');
        this.shownAt = now;
        this.hideAt = null;
        this.placeAt = 0;
      } else {
        root.classList.remove('is-in');
        this.hideAt = now + FADE_MS;
      }
    }
    if (message) {
      // One frame after unhiding, so the entry transition runs.
      if (now > this.shownAt && !root.classList.contains('is-in')) root.classList.add('is-in');
    } else if (this.hideAt !== null && now >= this.hideAt) {
      root.hidden = true;
      this.hideAt = null;
    }
    if (!root.hidden && now >= this.placeAt) {
      this.placeAt = now + PLACE_MS;
      this.place();
    }
  }

  place() {
    const doc = this.doc, win = doc.defaultView;
    if (!win || !(win.innerWidth > 0)) return;
    const stack = visibleRects(doc, STACK);
    const minimap = visibleRects(doc, '.vb-conquest-hud .cq-minimap')[0] ?? null;
    const slot = computeSlot({
      vw: win.innerWidth, vh: win.innerHeight,
      touch: !!doc.documentElement?.classList?.contains('vb-touch-mode'),
      height: this.root.offsetHeight || 90,
      minimap, stack,
      stick: visibleRects(doc, '.vb-touch-controls.is-active .vb-touch-stick-base')[0] ?? null,
      blockers: visibleRects(doc, BLOCKERS),
    });
    const key = `${slot.left}:${slot.bottom}:${slot.width}`;
    if (key === this.slotKey) return;
    this.slotKey = key;
    const style = this.root.style;
    style.setProperty('--inv-radio-left', `${slot.left}px`);
    style.setProperty('--inv-radio-bottom', `${slot.bottom}px`);
    style.setProperty('--inv-radio-width', `${slot.width}px`);
    // The width changes the wrapped height: measure again on the next frame.
    this.placeAt = 0;
  }

  dispose() {
    this.root?.remove();
    this.link?.remove();
    this.root = this.link = null;
  }
}
