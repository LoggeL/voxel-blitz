/**
 * The style meter at the right edge: the rank letter over its bar and, for a moment, the name of the last trick. Every value
 * comes from match.conquest.invasion.x.overkill and its events; this file only draws. Layout: docs/design/invasion/quiet-hud/quiet-a.jpg.
 */
import { RANKS, TRICKS, TOP_RANK, trickLabel } from '../../../../../shared/invasion/extras/overkill.js';
import { afterLayout, viewport } from '../../../ui/viewport.js';
import { hudPx } from '../../../ui/hud-scale.js';

const LINE_MS = 2200;
const TOUCH_LINE_MS = 1700;

const calm = () => globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
const touch = () => document.documentElement.classList.contains('vb-touch-mode');

/** Touch layout: card height with its pipes above, the trick under it, and what it keeps clear of. */
const SMALL = { width: 66, right: 12, above: 16, height: 42, line: 48 };
const BLOCKERS = '.vb-touch-controls.is-active button, .vb-touch-controls.is-active .vb-touch-weapon, .invb-bar, .vbi-tut, .vb-career-badge, .inv-relic, .inv-top > *';

/**
 * The first free place in the right column of a phone, from the top: { top, tight }, or null when it is full.
 * `tight`: no room for the name of a trick under the card. Rects are viewport rects.
 */
export function freeSlot({ left, right, vh, rects }) {
  const { above, height, line } = SMALL, column = rects.filter(r => r.left < right && r.right > left);
  let top = above + 8;
  for (let pass = 0; pass <= column.length; pass++) {
    const hit = column.find(r => r.top < top + height + 2 && r.bottom > top - above);
    if (!hit) {
      if (top + height > vh * 0.72) return null;
      return { top: Math.round(top), tight: column.some(r => r.top >= top && r.top < top + height + line) };
    }
    top = hit.bottom + above;
  }
  return null;
}

function el(tag, cls, parent, text) {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text !== undefined) node.textContent = text;
  parent?.appendChild(node);
  return node;
}
const setText = (node, value) => { if (node.textContent !== value) node.textContent = value; };
const setData = (node, key, value) => { if (node.dataset[key] !== value) node.dataset[key] = value; };

export function createMeter() {
  const glow = el('div', 'inv-xok-glow');
  glow.setAttribute('aria-hidden', 'true');
  const root = el('section', 'inv-xok');
  root.setAttribute('aria-label', 'Style meter');
  root.hidden = true;
  const card = el('div', 'inv-xok-card', root);
  const letter = el('b', 'inv-xok-letter', card, RANKS[0].letter);
  const word = el('span', 'inv-xok-word', card);
  const bar = el('span', 'inv-xok-bar', card), fill = el('i', '', bar);
  const chain = el('span', 'inv-xok-chain', card);
  const line = el('div', 'inv-xok-trick', root);
  line.hidden = true;
  const last = { name: el('span', '', line), points: el('b', '', line), until: 0, trick: -1, total: 0 };
  document.body.append(glow, root);
  let rank = 0, width = -1, shown = false, placeAt = 0, placed = false;

  const play = (node, frames, duration, easing = 'cubic-bezier(.2,1.5,.4,1)') => { if (!calm()) node.animate?.(frames, { duration, easing }); };

  /** Phones: the build bar, the field manual and the buttons decide what is free. */
  function place(now) {
    if (now < placeAt) return;
    placeAt = now + 400;
    if (!touch()) { if (placed) { placed = false; root.style.top = ''; delete root.dataset.tight; } return; }
    placed = true;
    afterLayout(fit);
  }

  function fit() {
    if (root.hidden || !root.isConnected) return;
    const rects = [];
    for (const node of document.querySelectorAll(BLOCKERS)) {
      const r = node.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) rects.push(r);
    }
    const right = root.getBoundingClientRect().right || viewport.innerWidth - SMALL.right;
    const slot = freeSlot({ left: right - SMALL.width, right, vh: viewport.innerHeight, rects });
    root.style.top = slot ? `${hudPx(slot.top)}px` : '';
    setData(root, 'tight', String(!slot || slot.tight));
  }

  return {
    root,
    /** `data`: { rank, bar 0..100, chain, state '' | 'stops' | 'tutti' } or null for an empty meter. */
    draw(data, now, visible) {
      const on = visible && (!!data || last.until > now);
      if (on !== shown) { shown = on; root.hidden = !on; placeAt = 0; }
      setData(glow, 'on', visible && data?.state ? data.state : '');
      if (!on) return;
      place(now);
      const r = data?.rank ?? 0, state = data?.state ?? '';
      if (r !== rank || root.dataset.rank === undefined) {
        setData(root, 'rank', String(r));
        setText(letter, RANKS[r].letter);
        if (r > rank) {
          play(letter, [{ transform: 'scale(2.6) rotate(-14deg)', opacity: 0 }, { transform: 'scale(.86) rotate(2deg)', opacity: 1, offset: 0.55 }, { transform: 'none' }], 300, 'ease-out');
          const k = 2 + r;
          play(card, [0, -1, 0.8, -0.5, 0.25, 0].map(s => ({ transform: `translate(${s * k}px, ${-s * k * 0.6}px)` })), 260, 'linear');
        }
        rank = r;
      }
      setData(root, 'state', state);
      // The letter is the rank; words are for the two moments that change the rules.
      setText(word, state === 'tutti' ? 'TUTTI' : state === 'stops' ? 'ALL STOPS OUT' : '');
      const next = Math.max(0, Math.min(100, Math.round(data?.bar ?? 0)));
      if (next !== width) { width = next; fill.style.transform = `scaleX(${next / 100})`; }
      setText(chain, data?.chain > 1 ? `x${data.chain}` : '');
      if (last.until <= now && !line.hidden) { line.hidden = true; last.trick = -1; }
    },
    /** The last trick by name; the same one again adds up. */
    trick(index, points, n, now) {
      if (!TRICKS[index]) return;
      const again = last.trick === index && last.until > now && n > 0;
      Object.assign(last, { trick: index, until: now + (touch() ? TOUCH_LINE_MS : LINE_MS), total: again ? last.total + points : points });
      last.name.textContent = trickLabel(index, n);
      last.points.textContent = `+${last.total}`;
      line.hidden = false;
      play(line, [{ transform: 'translateX(18px)', opacity: 0 }, { transform: 'none', opacity: 1 }], 160, 'ease-out');
      play(card, [{ transform: 'none' }, { transform: 'translateX(-4px)' }, { transform: 'none' }], 130, 'ease-out');
    },
    /** The bar runs hot in time with the shots of a soldier with all stops out. */
    beat() { play(bar, [{ filter: 'brightness(2.2)' }, { filter: 'none' }], 160, 'ease-out'); },
    reset() { last.until = 0; last.trick = -1; line.hidden = true; rank = 0; },
    get top() { return rank === TOP_RANK; },
    dispose() { glow.remove(); root.remove(); },
  };
}
