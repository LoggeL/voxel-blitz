import { el, loadPref } from './menu-constants.js';
import { DEFAULT_QUICK_PLAY, QUICK_PLAY, QUICK_PLAY_IDS, isQuickPlayId } from '../../../shared/quick-play.js';

const PREF = 'vb-quick';
const ICONS = {
  fun: '<path d="m24 6 5 12 13 1-10 9 3 13-11-7-11 7 3-13-10-9 13-1Z"/>',
  tdm: '<circle cx="16" cy="16" r="7"/><circle cx="33" cy="18" r="5"/><path d="M4 41V31c0-10 24-10 24 0v10ZM33 28c6 0 11 3 11 8v5"/>',
  conquest: '<path d="M15 42V6m0 2h20l-5 7 5 7H15M6 42h24"/>',
  invasion: '<path d="M24 4 7 10v13c0 11 7 17 17 21 10-4 17-10 17-21V10Z"/>',
};

/**
 * The row of modes under QUICK PLAY (design docs/design/nine/quick-a). It remembers the last
 * choice, so a returning player still needs one click. Both menus use it (boot/menu-boot.js, menu-lobby.js).
 */
export function buildQuickModes(box, hint) {
  const stored = loadPref(PREF, DEFAULT_QUICK_PLAY);
  const modes = { id: isQuickPlayId(stored) ? stored : DEFAULT_QUICK_PLAY };
  let players = {};
  box.classList.add('with-modes');
  const row = el('div', 'vb-quick-modes', box);
  row.setAttribute('role', 'radiogroup');
  row.setAttribute('aria-label', 'Quick Play mode');
  const buttons = QUICK_PLAY_IDS.map(id => {
    const button = el('button', 'vb-quick-mode', row);
    button.type = 'button';
    button.dataset.quick = id;
    button.setAttribute('role', 'radio');
    const icon = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    for (const [key, value] of Object.entries({ viewBox: '0 0 48 48', 'aria-hidden': 'true', fill: 'none', stroke: 'currentColor',
      'stroke-width': '3', 'stroke-linejoin': 'round' })) icon.setAttribute(key, value);
    icon.innerHTML = ICONS[id];
    button.appendChild(icon);
    el('span', '', button).textContent = QUICK_PLAY[id].label;
    button.addEventListener('click', () => select(id));
    return button;
  });
  row.addEventListener('keydown', event => {
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key];
    if (!step) return;
    event.preventDefault();
    const next = QUICK_PLAY_IDS[(QUICK_PLAY_IDS.indexOf(modes.id) + step + QUICK_PLAY_IDS.length) % QUICK_PLAY_IDS.length];
    select(next);
    buttons[QUICK_PLAY_IDS.indexOf(next)].focus();
  });
  const sync = () => {
    for (const button of buttons) {
      const on = button.dataset.quick === modes.id;
      button.setAttribute('aria-checked', String(on));
      button.tabIndex = on ? 0 : -1;
    }
    const n = players[modes.id] | 0;
    hint.textContent = `${QUICK_PLAY[modes.id].label} · ${n ? `${n} ${n === 1 ? 'PLAYER' : 'PLAYERS'} ONLINE` : 'BOTS FILL THE ROOM'}`;
  };
  const select = id => {
    modes.id = id;
    try { localStorage.setItem(PREF, id); } catch { /* the choice lasts for this page */ }
    sync();
  };
  /** Humans in the running Quick Play rooms, from GET /api/lobbies. */
  modes.refresh = async () => {
    try {
      const response = await fetch('/api/lobbies', { cache: 'no-store' });
      if (!response.ok) return;
      players = (await response.json()).quick ?? {};
      sync();
    } catch { /* the hint stays as it is */ }
  };
  sync();
  return modes;
}
