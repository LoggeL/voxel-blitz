// RECORDS: Killhouse, Invasion and the demolition yard side by side (docs/design/nine/records-b.jpg).
// Opened from the main menu, and from a lobby, where it can compare only the people in it.
import { RECORD_BOARDS, RECORD_COLUMNS, RECORD_HEADINGS, YARD_JOBS, recordBoard, recordText } from '../../../shared/records.js';
import { assetUrl, loadCssChunk } from '../boot/asset-url.js';
import { driveDialogWithPad } from './dialog-pad.js';
import { el } from './menu-constants.js';

const SCOPES = Object.freeze([['lobby', 'THIS LOBBY'], ['all', 'ALL TIME'], ['week', 'THIS WEEK']]);
const GROUPS = Object.freeze([
  { id: 'killhouse', title: 'KILLHOUSE COURSE', image: '/assets/maps/killhouse-range.webp', empty: 'NOBODY HAS FINISHED THE COURSE YET' },
  { id: 'invasion', title: 'INVASION', image: '/assets/maps/longwatch.jpg', empty: 'NO WAVE SURVIVED HERE YET' },
  { id: 'yard', title: 'DEMOLITION YARD', image: '/assets/ui/records-yard.webp', empty: 'NOBODY HAS DONE THIS JOB YET' },
]);
/** Inside a list the heading already says what is counted. */
const cellText = (board, row) => (board.unit === 'wave' || board.unit === 'swings' ? String(row.v) : recordText(board, row));

class RecordsPage {
  constructor() {
    this.scope = 'all';
    this.data = {}; // scope -> boards
    this.shown = { killhouse: 'killhouse', invasion: '', yard: '' };
  }

  /** `lobby`: { difficulty } of the lobby it is opened from. */
  open({ navigation = null, opener = null, lobby = null } = {}) {
    this._build();
    Object.assign(this, { navigation, opener });
    this.data = {};
    this.scopeButtons.lobby.hidden = !lobby;
    this.scope = lobby ? 'lobby' : 'all';
    if (lobby?.difficulty) this.shown.invasion = `invasion-${lobby.difficulty}`;
    if (!this.dialog.open) this.dialog.showModal();
    navigation?.open(this, () => this.close());
    this.scopeButtons[this.scope].focus({ preventScroll: true });
    this.dialog.scrollTop = 0;
    driveDialogWithPad(this.dialog, () => this.close());
    void this._select(this.scope);
  }

  close() {
    this.navigation?.close(this);
    if (!this.dialog?.open) return;
    this.dialog.close();
    if (this.opener?.isConnected) this.opener.focus();
  }

  _build() {
    if (this.dialog) return;
    void loadCssChunk('records');
    const dialog = this.dialog = el('dialog', 'vb-records', document.body, 'records-page');
    dialog.setAttribute('aria-labelledby', 'records-title');
    const head = el('header', 'vb-records-head', dialog);
    el('h2', '', head, 'records-title').textContent = 'RECORDS';
    const scopes = el('div', 'vb-records-scopes', head);
    scopes.setAttribute('role', 'group');
    scopes.setAttribute('aria-label', 'Which results');
    this.scopeButtons = {};
    for (const [scope, label] of SCOPES) {
      const button = this.scopeButtons[scope] = el('button', '', scopes);
      button.type = 'button';
      button.textContent = label;
      button.addEventListener('click', () => void this._select(scope));
    }
    const close = el('button', 'vb-records-close', head);
    close.type = 'button';
    close.textContent = '\u00d7';
    close.setAttribute('aria-label', 'Close records');
    close.addEventListener('click', () => this.close());
    const columns = el('div', 'vb-records-columns', dialog);
    this.columns = GROUPS.map(group => this._buildColumn(columns, group));
    this.status = el('p', 'vb-records-status', dialog);
    this.status.setAttribute('role', 'status');
    dialog.addEventListener('cancel', (event) => { event.preventDefault(); this.close(); });
    // The lobby and the menu behind listen for the same keys.
    dialog.addEventListener('keydown', (event) => event.stopPropagation());
  }

  _buildColumn(parent, group) {
    const root = el('section', 'vb-records-column', parent);
    const title = el('h3', '', root, `records-${group.id}`);
    title.textContent = group.title;
    root.setAttribute('aria-labelledby', title.id);
    const picture = el('div', 'vb-records-picture', root);
    const image = el('img', '', picture);
    Object.assign(image, { src: assetUrl(group.image), alt: '', decoding: 'async' });
    const column = { group, root };
    if (group.id !== 'killhouse') {
      const stepper = el('div', 'vb-records-stepper', picture);
      const step = (label, text, by) => {
        const button = el('button', '', stepper);
        button.type = 'button';
        button.textContent = text;
        button.setAttribute('aria-label', label);
        button.addEventListener('click', () => this._step(group.id, by));
      };
      const what = group.id === 'yard' ? 'job' : 'difficulty';
      step(`Previous ${what}`, '\u2039', -1);
      column.name = el('span', '', stepper);
      column.name.setAttribute('aria-live', 'polite');
      step(`Next ${what}`, '\u203a', 1);
    }
    column.heading = el('span', 'vb-records-heading', root);
    column.own = el('strong', 'vb-records-own', root);
    const list = el('div', 'vb-records-list', root);
    const table = el('table', '', list);
    const headRow = el('tr', '', el('thead', '', table));
    el('th', '', headRow).textContent = '#';
    el('th', '', headRow).textContent = 'CALLSIGN';
    column.unit = el('th', '', headRow);
    for (const cell of headRow.children) cell.scope = 'col';
    column.rows = el('tbody', '', table);
    column.empty = el('p', 'vb-records-empty', list);
    column.empty.textContent = group.empty;
    column.you = el('div', 'vb-records-you', root);
    return column;
  }

  _step(groupId, by) {
    const boards = RECORD_BOARDS.filter(board => board.group === groupId);
    const at = boards.findIndex(board => board.id === this.shown[groupId]);
    this.shown[groupId] = boards[(at + by + boards.length) % boards.length].id;
    this._render();
  }

  async _select(scope) {
    this.scope = scope;
    this._render();
    if (this.data[scope]) return;
    this.status.textContent = '';
    try {
      const query = scope === 'lobby' ? 'lobby=1' : `period=${scope}`;
      const response = await fetch(`/api/records?${query}`, { cache: 'no-store' });
      if (!response.ok) throw new Error(String(response.status));
      const { boards, lobby } = await response.json();
      this.data[scope] = boards;
      if (scope === 'lobby' && !lobby) this.status.textContent = 'You are not in a lobby any more. These are all results.';
    } catch {
      if (this.scope === scope) this.status.textContent = 'The records could not be loaded. Try again in a moment.';
    }
    if (this.scope === scope) this._render();
  }

  /** What a column opens with: where the player has a result, else the usual one. */
  _defaultBoard(groupId, boards) {
    const own = RECORD_BOARDS.filter(board => board.group === groupId && boards[board.id]?.you);
    if (groupId === 'invasion') return (own.sort((a, b) => boards[b.id].you.v - boards[a.id].you.v)[0] ?? recordBoard('invasion-veteran')).id;
    return (own[0] ?? recordBoard(`yard-${YARD_JOBS[0].id}`)).id;
  }

  _render() {
    for (const [scope, button] of Object.entries(this.scopeButtons)) button.setAttribute('aria-pressed', String(scope === this.scope));
    const boards = this.data[this.scope];
    this.dialog.setAttribute('aria-busy', String(!boards));
    if (boards) for (const id of ['invasion', 'yard']) this.shown[id] ||= this._defaultBoard(id, boards);
    for (const column of this.columns) {
      const board = recordBoard(this.shown[column.group.id]), data = board && boards?.[board.id];
      if (column.name) column.name.textContent = board?.label ?? '';
      if (board) {
        column.heading.textContent = `YOUR ${RECORD_HEADINGS[board.unit]}`;
        column.unit.textContent = RECORD_COLUMNS[board.unit];
      }
      column.own.textContent = data?.you ? recordText(board, data.you) : '\u2014';
      column.rows.replaceChildren();
      for (const row of data?.rows ?? []) {
        const line = el('tr', row.you ? 'is-you' : '', column.rows);
        el('td', '', line).textContent = row.rank;
        el('td', '', line).textContent = row.name;
        el('td', '', line).textContent = cellText(board, row);
      }
      column.empty.hidden = !data || data.rows.length > 0;
      column.you.replaceChildren();
      if (!data?.you) continue;
      el('span', '', column.you).textContent = `#${data.you.rank} OF ${data.count}`;
      el('span', '', column.you).textContent = data.you.name;
      el('span', '', column.you).textContent = recordText(board, data.you);
    }
  }
}

const page = new RecordsPage();
export const openRecords = (options) => page.open(options);
