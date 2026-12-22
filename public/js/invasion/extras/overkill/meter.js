/**
 * The card of the style meter at the right edge: rank letter, word, bar, chain, the last tricks. Every value comes from
 * match.conquest.invasion.x.overkill and its events; this file only draws. Layout: docs/design/invasion/carnival-a-reference.jpg.
 */
import { RANKS, TRICKS, TOP_RANK, trickLabel } from '../../../../../shared/invasion/extras/overkill.js';

const LINES = 3;
const LINE_MS = 4200;
const TOUCH_LINE_MS = 1700;
const PIPES = 9;

const calm = () => globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
const touch = () => document.documentElement.classList.contains('vb-touch-mode');

/** Touch layout: card height with its pipes above, the trick under it, and what it keeps clear of. */
const SMALL = { width: 66, right: 12, above: 16, height: 42, line: 48 };
const BLOCKERS = '.vb-touch-controls.is-active button, .vb-touch-controls.is-active .vb-touch-weapon, .invb-bar, .vbi-tut, .vb-career-badge, .inv-contact, .inv-relic, .inv-top > *';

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
  const pipes = el('div', 'inv-xok-pipes', root);
  pipes.setAttribute('aria-hidden', 'true');
  for (let i = 0; i < PIPES; i++) el('i', '', pipes).style.setProperty('--i', String(i));
  const card = el('div', 'inv-xok-card', root);
  const letter = el('b', 'inv-xok-letter', card, RANKS[0].letter);
  const word = el('span', 'inv-xok-word', card, RANKS[0].word);
  const bar = el('span', 'inv-xok-bar', card), fill = el('i', '', bar);
  const chain = el('span', 'inv-xok-chain', card);
  const list = el('ol', 'inv-xok-tricks', root);
  const lines = Array.from({ length: LINES }, () => {
    const node = el('li', '', list);
    node.hidden = true;
    return { node, name: el('span', '', node), points: el('b', '', node), note: el('small', '', node), until: 0, trick: -1 };
  });
  document.body.append(glow, root);
  /** Tricks explained once: the note under a name shows the first time only. */
  const told = new Set();
  let rank = 0, width = -1, shown = false, placeAt = 0, placed = false;

  const play = (node, frames, duration, easing = 'cubic-bezier(.2,1.5,.4,1)') => { if (!calm()) node.animate?.(frames, { duration, easing }); };

  /** Phones: the build bar, the field manual and the buttons decide what is free. */
  function place(now) {
    if (now < placeAt) return;
    placeAt = now + 400;
    if (!touch()) { if (placed) { placed = false; root.style.top = ''; delete root.dataset.tight; } return; }
    placed = true;
    const rects = [];
    for (const node of document.querySelectorAll(BLOCKERS)) {
      const r = node.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) rects.push(r);
    }
    const right = root.getBoundingClientRect().right || innerWidth - SMALL.right;
    const slot = freeSlot({ left: right - SMALL.width, right, vh: innerHeight, rects });
    root.style.top = slot ? `${slot.top}px` : '';
    setData(root, 'tight', String(!slot || slot.tight));
  }

  return {
    root,
    /** `data`: { rank, bar 0..100, chain, state '' | 'stops' | 'tutti' } or null for an empty meter. */
    draw(data, now, visible) {
      const busy = lines.some(l => l.until > now), on = visible && (!!data || busy);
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
      setText(word, state === 'tutti' ? 'TUTTI' : state === 'stops' ? 'ALL STOPS OUT' : RANKS[r].word);
      const next = Math.max(0, Math.min(100, Math.round(data?.bar ?? 0)));
      if (next !== width) { width = next; fill.style.transform = `scaleX(${next / 100})`; }
      setText(chain, data?.chain > 1 ? `x${data.chain}` : '');
      for (const l of lines) if (l.until <= now && !l.node.hidden) { l.node.hidden = true; l.trick = -1; }
    },
    /** A trick slams in on top of the list; the older ones move down and fade. */
    trick(index, points, n, supply, now) {
      const trick = TRICKS[index];
      if (!trick) return;
      const small = touch(), again = lines.find(l => l.trick === index && l.until > now && n > 0);
      const line = again ?? lines.reduce((old, l) => (l.until < old.until ? l : old));
      const total = again ? again.total + points : points;
      Object.assign(line, { trick: index, until: now + (small ? TOUCH_LINE_MS : LINE_MS), total });
      line.name.textContent = trickLabel(index, n);
      line.points.textContent = `+${total}`;
      const news = !told.has(index) && !small;
      told.add(index);
      line.note.textContent = [news ? trick.note : '', supply > 0 ? `+${Math.round(supply)}\u00a0supply` : ''].filter(Boolean).join(' ');
      line.node.hidden = false;
      list.prepend(line.node);
      play(line.node, [{ transform: 'translateX(26px) scale(1.5) skewX(-14deg)', opacity: 0 }, { transform: 'translateX(-5px) scale(.97)', opacity: 1, offset: 0.5 }, { transform: 'none' }], 230, 'ease-out');
      play(card, [{ transform: 'none' }, { transform: 'translateX(-4px)' }, { transform: 'none' }], 130, 'ease-out');
    },
    /** The bar runs hot in time with the shots of a soldier with all stops out. */
    beat() { play(pipes, [{ filter: 'brightness(2.2)' }, { filter: 'none' }], 160, 'ease-out'); },
    reset() { for (const l of lines) { l.until = 0; l.trick = -1; l.node.hidden = true; } rank = 0; },
    get top() { return rank === TOP_RANK; },
    dispose() { glow.remove(); root.remove(); },
  };
}
