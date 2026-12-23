/**
 * The relic in the hands: it takes the place of the weapon card, which is away with the gun. Icon and charge; the name and
 * what the buttons do for a few seconds, and for a moment how far the last machine flew. On phones it finds a place that
 * keeps off everything that can be tapped.
 */
import { RELIC_RULES } from '../../../../../shared/invasion/extras/relics.js';
import { bindingLabel, hintDevice } from '../../../keybindings.js';
import { afterLayout } from '../../../ui/viewport.js';
import { hudPx } from '../../../ui/hud-scale.js';

const STYLESHEET = '/styles/invasion-x-relics.css';
/** What the buttons do is shown this long, the second time with the same relic shorter; then the card is just a bar. */
const TEACH_MS = [9000, 3000];
const PLACE_MS = 250, GAP = 10, PIPS = 20;
const ICONS = Object.freeze({
  clapper: '<path d="M8 25 21 12"/><circle cx="24" cy="9" r="5.4"/><path d="M6 27.5a2.4 2.4 0 1 0-2.6 1.7"/>',
  organ: '<path d="M5 8v17M10 5v20M15 3.5V25M20 6v19M25 10v15"/><path d="M3 25.5h25v3H3z"/>',
  saw: '<circle cx="16" cy="16" r="9.5"/><circle cx="16" cy="16" r="3.4"/><path d="m16 6.5 2.5-4M24 11l4.5-1M24.5 20.5l3.5 3M16 25.5l-2.5 4M7.5 21l-4.5 1M7.5 11.5 4 8.5"/>',
  censer: '<path d="M16 2v8M10 13l6-4 6 4"/><path d="M8 15h16c0 7-3 11-8 11s-8-4-8-11z"/><path d="M12 19h8M16 26v3"/>',
});
/** What fires, what aims, what changes the gun, by device; the last one puts the relic down. */
const KEYS = Object.freeze({ touch: ['FIRE', 'AIM', '\u21c4'], pad: ['RT', 'LT', 'Y'], keyboard: ['LMB', 'RMB', null] });

/** Everything that is tapped or read and may stand where the card wants to be. */
const BLOCKERS = '.vb-touch-controls.is-active button, .vb-touch-controls.is-active .vb-touch-stick-base, [data-inv-hotbar], #healthbar, #grenade-count, .vb-conquest-hud .cq-minimap, .inv-top, .inv-ready, .vbi-tut';

const edges = r => ({ left: r.left, top: r.top, right: r.right, bottom: r.bottom });
const overlaps = (a, b) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;

/**
 * Where the card goes, viewport px. Desktop: in the weapon card's place, on its lower right corner. Phones have that card in
 * the top corner among everything else, so there it stands over the thumb buttons (`thumbs`: [upper, lower]) or beside them.
 */
export function placeCard({ vw, vh, width, height, anchor, thumbs = null, blockers = [] }) {
  const at = (left, top) => ({ left: Math.round(Math.max(6, Math.min(vw - width - 6, left))), top: Math.round(Math.max(6, Math.min(vh - height - 6, top))) });
  // Held sideways the place beside them comes first: over the upper one stand the ammo card and the style badge.
  const spots = thumbs ? [[thumbs[0].right - width, thumbs[0].top - GAP - height], [thumbs[1].left - GAP - width, thumbs[1].bottom - height]].sort((a, b) => (vw > vh ? a[0] - b[0] : 0))
    : anchor ? [[anchor.right - width, anchor.bottom - height]]
    : [[vw - width - 12, vh - height - 12]];
  const inWay = spot => blockers.filter(b => overlaps({ left: spot.left, top: spot.top, right: spot.left + width, bottom: spot.top + height }, b));
  for (const [left, top] of spots) { const spot = at(left, top); if (!inWay(spot).length) return spot; }
  // Climb over what is in the way, one thing at a time.
  let spot = at(...spots[0]);
  for (let i = 0; i < 12; i++) {
    const hit = inWay(spot);
    if (!hit.length) return spot;
    spot = at(spot.left, Math.min(...hit.map(b => b.top)) - GAP - height);
  }
  return spot;
}

export class RelicCard {
  constructor(doc = globalThis.document) {
    this.doc = doc?.body && doc.createElement ? doc : null;
    this.shown = null;
    if (!this.doc) return;
    const make = (tag, name, parent) => { const node = this.doc.createElement(tag); if (name) node.className = name; parent?.appendChild(node); return node; };
    this.link = make('link', '', null);
    this.link.rel = 'stylesheet';
    this.link.href = STYLESHEET;
    (this.doc.head ?? this.doc.body).appendChild(this.link);
    const root = this.root = make('div', 'inv-relic', null);
    root.hidden = true;
    root.setAttribute('role', 'status');
    const top = make('div', 'inv-relic-top', root);
    this.icon = make('span', 'inv-relic-icon', top);
    const head = make('div', 'inv-relic-head', top);
    this.name = make('strong', '', head);
    this.note = make('span', 'inv-relic-note', head);
    this.bar = make('div', 'inv-relic-bar', root);
    this.bar.setAttribute('role', 'meter');
    this.bar.setAttribute('aria-label', 'Relic charge');
    this.fill = make('i', '', this.bar);
    this.keys = make('div', 'inv-relic-keys', root);
    this.doc.body.appendChild(root);
    this.noteUntil = 0;
    this.placeAt = 0;
    this.last = '';
    this.taught = new Set();
    this.teachUntil = 0;
  }

  /** `relic` its shared row or null. */
  render(relic, { charge = 0, level = 0, state = '' } = {}, now = 0) {
    const root = this.root;
    if (!root) return;
    const id = relic?.id ?? null;
    if (id !== this.shown) {
      this.shown = id;
      this.last = '';
      root.hidden = !id;
      if (id) this.doc.body.dataset.invRelic = id; else delete this.doc.body.dataset.invRelic;
      if (id) {
        this.icon.innerHTML = `<svg viewBox="0 0 32 32" aria-hidden="true">${ICONS[id]}</svg>`;
        this.name.textContent = relic.name;
        this.noteUntil = 0;
        this.placeAt = 0;
        this.teachUntil = now + TEACH_MS[this.taught.has(id) ? 1 : 0];
        this.taught.add(id);
        root.classList.remove('is-in');
        void root.offsetWidth;
        root.classList.add('is-in');
      }
    }
    if (!id) return;
    const share = Math.max(0, Math.min(1, charge / RELIC_RULES.charge));
    const note = now < this.noteUntil ? this.noteText : state || (level > 0 ? `SPEED ${'I'.repeat(Math.min(3, level))}${level > 3 ? '+' : ''}` : '');
    const device = hintDevice(), key = `${Math.ceil(share * PIPS * 2)}|${note}|${device}`;
    if (key !== this.last) {
      if (!this.last || this.device !== device) this._keys(relic, device);
      this.last = key;
      this.fill.style.transform = `scaleX(${share.toFixed(3)})`;
      this.bar.setAttribute('aria-valuenow', String(Math.round(share * 100)));
      root.classList.toggle('is-low', share < 0.22);
      root.classList.toggle('is-far', now < this.noteUntil);
      this.note.textContent = note;
    }
    const known = now >= this.teachUntil;
    if (this.keys.hidden !== known) { this.keys.hidden = known; root.classList.toggle('is-known', known); this.placeAt = 0; }
    if (now >= this.placeAt) { this.placeAt = now + PLACE_MS; afterLayout(() => this.root && this._place()); }
  }

  /** A line that stands for a moment: "41 M". */
  say(text, now, ms = 2200) { this.noteText = text; this.noteUntil = now + ms; }

  _keys(relic, device) {
    this.device = device;
    this.keys.textContent = '';
    const row = (label, what) => {
      const item = this.doc.createElement('span'), cap = this.doc.createElement('kbd');
      cap.textContent = label;
      item.append(cap, what);
      this.keys.appendChild(item);
    };
    const [a, b, drop] = KEYS[device];
    row(a, relic.a);
    row(b, relic.b);
    row(drop ?? bindingLabel('dropWeapon'), 'PUT DOWN');
  }

  _place() {
    const win = this.doc.defaultView, root = this.root;
    if (!win?.innerWidth) return;
    const rectOf = node => { const r = node?.getBoundingClientRect?.(); return r && r.width > 0 && r.height > 0 ? r : null; };
    const own = rectOf(root), blockers = [];
    if (!own) return;
    for (const node of this.doc.querySelectorAll(BLOCKERS)) {
      if (win.getComputedStyle(node).visibility === 'hidden') continue;
      const r = rectOf(node);
      if (r) blockers.push(r);
    }
    const jump = this.device === 'touch' ? rectOf(this.doc.getElementById('touch-jump')) : null, crouch = jump && (rectOf(this.doc.getElementById('touch-crouch')) ?? jump);
    const thumbs = jump ? [jump, crouch] : null;
    const ammo = rectOf(this.doc.getElementById('ammo')), pouch = rectOf(this.doc.getElementById('grenade-count'));
    const anchor = ammo && { ...edges(ammo), right: Math.max(ammo.right, pouch?.right ?? 0) };
    const spot = placeCard({ vw: win.innerWidth, vh: win.innerHeight, width: own.width, height: own.height, anchor, thumbs, blockers: thumbs ? blockers : [] });
    root.style.left = `${hudPx(spot.left)}px`;
    root.style.top = `${hudPx(spot.top)}px`;
  }

  dispose() {
    if (!this.doc) return;
    delete this.doc.body.dataset.invRelic;
    this.root.remove();
    this.link.remove();
  }
}
