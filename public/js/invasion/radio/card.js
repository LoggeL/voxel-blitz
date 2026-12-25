/**
 * The one line of text on the screen (../voice.js): a callout (coloured title, what to do, an arrow to where) or a radio
 * line. No box. On the desktop it stands centred over the hotbar like a subtitle; upright phones have it above the move
 * stick, clear of the thumb buttons, and a phone held sideways at the free lower edge between the thumbs.
 */
import { afterLayout } from '../../ui/viewport.js';
import { hudPx, hudSize } from '../../ui/hud-scale.js';
import { ARROW, aimArrow } from '../hud/aim.js';

const STYLESHEET = '/styles/invasion-radio.css';
const PLACE_MS = 300;
const FADE_MS = 240;
const WIDE = 640;

const BLOCKERS = '.vb-touch-controls.is-active button, [data-inv-hotbar], .invb-card, .invb-touch-btn, .inv-relic:not([hidden])';
/** On a phone it moves above these as well; on a desktop they stand at the crosshair, far from the line. */
const TOUCH_BLOCKERS = `${BLOCKERS}, .invb-verdict`;

/**
 * Where the line goes, in CSS px: { left, bottom, width }. Rects are viewport rects { left, top, right, bottom }.
 */
export function computeSlot({ vw, vh, touch = false, height = 60, stick = null, blockers = [] }) {
  if (!touch) {
    const width = Math.min(WIDE, vw - 24), left = Math.round((vw - width) / 2);
    let bottom = Math.round(Math.min(120, vh * 0.16));
    for (const rect of blockers) {
      if (rect.top < vh / 2 || rect.left >= left + width || rect.right <= left) continue;
      bottom = Math.max(bottom, Math.round(vh - rect.top + 16));
    }
    return { left, bottom: Math.min(bottom, vh - height - 8), width };
  }
  if (vw > vh && stick) {
    const low = [stick, ...blockers].filter(r => r.bottom > vh - 10 - height && r.top < vh - 10);
    const from = Math.max(...low.filter(r => r.left < vw / 2).map(r => r.right)) + 8;
    const to = Math.min(vw - 12, ...low.filter(r => r.left >= vw / 2).map(r => r.left)) - 8;
    if (to - from >= 180) return { left: Math.round(from), bottom: 10, width: Math.round(Math.min(340, to - from)) };
  }
  const beside = stick && stick.left < vw / 2;
  const left = beside ? Math.round(Math.max(8, stick.left)) : 12;
  let bottom = beside ? Math.round(vh - stick.top + 12) : 150;
  let width = Math.min(beside ? 264 : 240, vw - left - 12);
  const minWidth = Math.min(184, width);
  for (let pass = 0; pass < 4; pass++) {
    let moved = false;
    for (const rect of blockers) {
      const top = vh - bottom - height, low = vh - bottom;
      if (rect.top >= low || rect.bottom <= top || rect.left >= left + width || rect.right <= left) continue;
      const room = Math.floor(rect.left - 8 - left);
      if (room >= minWidth) width = room;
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
    this.key = null;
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
    this.root.setAttribute('role', 'status');
    this.root.setAttribute('aria-live', 'polite');
    this.lead = make('b', 'inv-radio-lead', this.root);
    this.text = make('span', 'inv-radio-text', this.root);
    this.arrow = make('span', 'inv-arrow', this.root);
    this.arrow.innerHTML = ARROW;
    this.far = make('span', 'inv-radio-far', this.root);
    this.doc.body.appendChild(this.root);
  }

  /**
   * `message` is the callout (voice.js) or the radio line on air (queue.js), or null. Called every frame. Only a callout
   * and an allied soldier have a lead: the title, the callsign. The commander just speaks.
   */
  render(message, now, frame = null) {
    const root = this.root;
    if (!root) return;
    const callout = message?.title !== undefined;
    const key = !message ? null : callout ? `${message.key}|${message.title}|${message.detail ?? ''}` : message.serial;
    if (key !== this.key) {
      this.key = key;
      if (message) {
        const lead = (callout ? message.title : message.call) ?? '';
        this.lead.textContent = lead;
        this.lead.hidden = !lead;
        this.text.textContent = (callout ? message.detail : message.text) ?? '';
        root.dataset.tone = message.tone;
        root.dataset.kind = callout ? 'callout' : 'radio';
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
      const pointed = !!message.target && !!frame?.self && !!frame?.camera;
      this.arrow.hidden = this.far.hidden = !pointed;
      if (pointed) {
        const far = `${aimArrow(this.arrow, frame.camera, frame.self, message.target)} m`;
        if (this.far.textContent !== far) this.far.textContent = far;
      }
    } else if (this.hideAt !== null && now >= this.hideAt) {
      root.hidden = true;
      this.hideAt = null;
    }
    if (!root.hidden && now >= this.placeAt) {
      this.placeAt = now + PLACE_MS;
      afterLayout(() => this.root && !this.root.hidden && this.place());
    }
  }

  place() {
    const doc = this.doc, win = doc.defaultView;
    if (!win || !(win.innerWidth > 0)) return;
    const touch = !!doc.documentElement?.classList?.contains('vb-touch-mode');
    const slot = computeSlot({
      vw: win.innerWidth, vh: win.innerHeight, touch,
      height: (this.root.offsetHeight || 60) * hudSize.scale,
      stick: visibleRects(doc, '.vb-touch-controls.is-active .vb-touch-stick-base')[0] ?? null,
      blockers: visibleRects(doc, touch ? TOUCH_BLOCKERS : BLOCKERS),
    });
    const key = `${slot.left}:${slot.bottom}:${slot.width}:${hudSize.scale}`;
    if (key === this.slotKey) return;
    this.slotKey = key;
    const style = this.root.style;
    style.setProperty('--inv-radio-left', `${hudPx(slot.left)}px`);
    style.setProperty('--inv-radio-bottom', `${hudPx(slot.bottom)}px`);
    style.setProperty('--inv-radio-width', `${hudPx(slot.width)}px`);
    // The width changes the wrapped height: measure again on the next frame.
    this.placeAt = 0;
  }

  dispose() {
    this.root?.remove();
    this.link?.remove();
    this.root = this.link = null;
  }
}
