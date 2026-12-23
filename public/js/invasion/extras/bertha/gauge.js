// The charge of GRAND BERTHA: a slim segmented bar on top of the hotbar (reference: docs/design/invasion/carnival-c).
// It says what she is doing in one line and is the button on a phone.
import { afterLayout, viewport } from '../../../ui/viewport.js';
import { hudPx, hudSize } from '../../../ui/hud-scale.js';

const SEGMENTS = 15;
const GUN = '<svg viewBox="0 0 64 26" aria-hidden="true"><path fill="currentColor" d="M22 10.5 57 .6l1.6 0 .7 2.4-1 1L27 14.2zM3 15.6l4-2.4h9l2-3.6h9l3 3.4 4 2.6h20l5 2v2.2H3zM20.5 6.4h5.4l1.6 2.2H19z"/><g fill="currentColor"><circle cx="9" cy="22.6" r="2.7"/><circle cx="16" cy="22.6" r="2.7"/><circle cx="23" cy="22.6" r="2.7"/><circle cx="38" cy="22.6" r="2.7"/><circle cx="45" cy="22.6" r="2.7"/><circle cx="52" cy="22.6" r="2.7"/></g></svg>';

const make = (tag, cls, parent, text) => { const n = document.createElement(tag); n.className = cls; if (text !== undefined) n.textContent = text; parent?.appendChild(n); return n; };
const setText = (node, text) => { if (node.textContent !== text) node.textContent = text; };
const setData = (node, key, value) => { if (node.dataset[key] !== value) node.dataset[key] = value; };

export function createGauge(onOpen, touch) {
  const root = make('button', 'xb-gauge');
  root.type = 'button'; root.tabIndex = -1; root.hidden = true;
  root.dataset.touch = touch ? '1' : '0';
  // The radio card keeps clear of it, like of the hotbar.
  root.dataset.invHotbar = '';
  const icon = make('span', 'xb-gauge-icon', root);
  icon.innerHTML = GUN;
  const name = make('span', 'xb-gauge-name', root, 'GRAND BERTHA'), value = make('b', 'xb-gauge-value', root), key = make('kbd', 'xb-gauge-key', root);
  const track = make('span', 'xb-gauge-track', root), cells = Array.from({ length: SEGMENTS }, () => make('i', '', make('span', '', track)));
  const press = event => { event.preventDefault(); event.stopPropagation(); onOpen(); };
  root.addEventListener('pointerdown', press);
  for (const type of ['touchstart', 'touchend', 'mousedown', 'click']) root.addEventListener(type, event => event.stopPropagation());
  document.body.appendChild(root);

  let measuredAt = -Infinity, place = '', filled = -1, narrow = false;

  /** On the hotbar, as wide as it is, and gone with it: seat, map and deploy screen have no room for it. */
  function measure(now) {
    if (now - measuredAt < 200) return;
    measuredAt = now;
    afterLayout(fit);
  }

  function fit() {
    if (root.hidden || !root.isConnected) return;
    const bar = document.querySelector('.invb:not([hidden]) .invb-bar');
    const box = bar?.getBoundingClientRect(), there = box?.width >= 40;
    if ((root.style.visibility === 'hidden') === there) root.style.visibility = there ? '' : 'hidden';
    if (!there) return;
    // A phone held sideways has the hotbar under the wave panel: a chip at the lower edge, right of the stick.
    const aside = touch && box.width >= 200 && box.top < 140;
    narrow = aside || box.width < 200;
    const own = (root.offsetHeight || 28) * hudSize.scale;
    // On the ridge above it, or below when there is no room left at the top.
    const above = box.top - own - 6, below = above < 4;
    const next = aside ? `148|${Math.round(viewport.innerHeight - own - 14)}|${150 * hudSize.scale}`
      : `${Math.round(box.left)}|${Math.round(below ? box.bottom + 6 : above)}|${Math.round(box.width)}`;
    setData(root, 'narrow', narrow ? '1' : '0');
    const key = `${next}|${hudSize.scale}`;
    if (key === place) return;
    place = key;
    const [left, top, width] = next.split('|').map(hudPx);
    root.style.left = `${left}px`; root.style.top = `${top}px`; root.style.width = `${width}px`;
  }

  return {
    root,
    hide() { if (!root.hidden) root.hidden = true; },
    /** `view`: { charge 0..100, state 'charge' | 'ready' | 'wait' | 'busy' | 'shot', name, value, key } */
    render(view, now) {
      if (root.hidden) { root.hidden = false; measuredAt = -Infinity; }
      measure(now);
      setData(root, 'state', view.state);
      setData(root, 'empty', view.charge < 1 ? '1' : '0');
      setText(name, view.name); setText(value, narrow ? view.short || view.value || view.name : view.value);
      setText(key, view.key ?? ''); if (key.hidden !== !view.key) key.hidden = !view.key;
      const n = Math.max(0, Math.min(1, view.charge / 100)) * SEGMENTS;
      if (Math.abs(n - filled) > 0.02) { filled = n; cells.forEach((cell, i) => { cell.style.transform = `scaleX(${Math.max(0, Math.min(1, n - i)).toFixed(2)})`; }); }
    },
    dispose() { root.remove(); },
  };
}
