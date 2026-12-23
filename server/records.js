// The boards behind the RECORDS page: Killhouse times, Invasion waves and the jobs of the demolition yard.
// Everything is held in memory and written behind: records.json next to the careers, or the table vb_records.
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { RECORD_BOARDS, RECORD_DIFFICULTIES, RECORD_ROWS, compareResults, recordBoard, recordWeek, yardResult } from '../shared/records.js';
import { sanitizeName } from './protocol/admission.js';

/** Players a board remembers. The last ones make room. */
const BOARD_LIMIT = 5000;
const SAVE_DELAY_MS = 1500;
const YARD_WINDOW_MS = 10 * 60_000;
/** Finished yard jobs per window: one player, and one address (which may be the proxy of everybody). */
const YARD_LIMIT = Object.freeze({ player: 60, address: 1200 });

const count = value => Number.isSafeInteger(value) && value >= 0;
const result = row => (row && count(row.v) && count(row.t) && Number.isFinite(row.at) ? { v: row.v, t: row.t, at: row.at } : null);
/** A stored entry { name, best, week } with nothing else in it, or null. */
function readEntry(value) {
  const best = result(value?.best);
  if (!best || typeof value.name !== 'string' || !value.name) return null;
  const week = result(value.week);
  return { name: value.name.slice(0, 20), best, week: week && count(value.week.n) ? { ...week, n: value.week.n } : null };
}
/** A guest's career identity is the secret of the browser's cookie: the boards only ever hold a hash of it. */
export const recordPlayer = profileId => createHash('sha256').update(`records:${profileId}`).digest('hex').slice(0, 32);

export class RecordService {
  static async create(options = {}) {
    const service = new RecordService(options);
    await service.load();
    return service;
  }

  constructor({ directory = process.env.VB_DATA_DIR || './data', store = null, now = Date.now } = {}) {
    this.file = path.join(path.resolve(directory), 'records.json');
    this.store = store;
    this.now = now;
    this.boards = new Map(RECORD_BOARDS.map(({ id }) => [id, new Map()]));
    this.sorted = new Map();
    this.dirty = new Map(); // `${board} ${player}` -> [board, player]
    this.timer = null;
    this.saving = Promise.resolve();
    this.yardUse = new Map();
  }

  async load() {
    let rows = [];
    if (this.store) rows = await this.store.loadRecords();
    else {
      try {
        const saved = JSON.parse(readFileSync(this.file, 'utf8'));
        rows = Object.entries(saved.boards ?? {}).flatMap(([board, players]) => Object.entries(players).map(([player, entry]) => ({ board, player, entry })));
      } catch (error) {
        // A damaged file must not keep the game from starting, and must not be overwritten either.
        if (error.code !== 'ENOENT') {
          console.error('[records] could not read the boards, starting empty:', error.message);
          try { renameSync(this.file, `${this.file}.damaged-${this.now()}`); } catch { this.file = `${this.file}.new`; }
        }
      }
    }
    for (const { board, player, entry } of rows) {
      const read = readEntry(entry);
      if (read && this.boards.has(board) && /^[a-f0-9]{32}$/.test(player)) this.boards.get(board).set(player, read);
    }
  }

  /** Enter a result. Returns { improved, rank, count, best } of the player on that board, or null. */
  submit(boardId, profileId, name, { v, t = 0 }) {
    const board = recordBoard(boardId), players = this.boards.get(boardId);
    if (!board || !profileId || !count(v) || !count(t)) return null;
    const player = recordPlayer(profileId), at = this.now(), n = recordWeek(at), before = players.get(player);
    const ahead = old => !old || compareResults(board, { v, t }, old) < 0;
    const improved = ahead(before?.best), week = before?.week?.n === n ? before.week : null;
    if (improved || ahead(week) || before.name !== name) {
      players.set(player, {
        name: String(name || before?.name || 'PLAYER').slice(0, 20),
        best: improved ? { v, t, at } : before.best,
        week: ahead(week) ? { v, t, at, n } : week,
      });
      this._changed(boardId, player);
      if (players.size > BOARD_LIMIT) this._drop(boardId, this._order(boardId, false).at(-1));
    }
    const order = this._order(boardId, false), rank = order.indexOf(player) + 1;
    return { improved, rank: rank || null, count: order.length, best: rank ? players.get(player).best : { v, t, at } };
  }

  /** The guest's records go to the account they registered. */
  adopt(guestId, accountId) {
    const from = recordPlayer(guestId), to = recordPlayer(accountId);
    for (const [boardId, players] of this.boards) {
      const guest = players.get(from);
      if (!guest) continue;
      const board = recordBoard(boardId), own = players.get(to);
      const better = (a, b) => (!a ? b : !b ? a : compareResults(board, a, b) <= 0 ? a : b);
      const week = own?.week && guest.week && own.week.n !== guest.week.n ? (own.week.n > guest.week.n ? own.week : guest.week) : better(own?.week, guest.week);
      players.set(to, { name: own?.name ?? guest.name, best: better(own?.best, guest.best), week: week ?? null });
      this._changed(boardId, to);
      this._drop(boardId, from);
    }
  }

  /** Players of a board, the best first. */
  _order(boardId, weekly) {
    const n = recordWeek(this.now()), key = `${boardId}${weekly ? ` ${n}` : ''}`;
    let order = this.sorted.get(key);
    if (order) return order;
    const board = recordBoard(boardId), players = this.boards.get(boardId);
    const of = player => (weekly ? players.get(player).week : players.get(player).best);
    order = [...players.keys()].filter(player => !weekly || players.get(player).week?.n === n);
    order.sort((a, b) => compareResults(board, of(a), of(b)) || of(a).at - of(b).at);
    if (this.sorted.size > RECORD_BOARDS.length * 4) this.sorted.clear();
    this.sorted.set(key, order);
    return order;
  }

  /**
   * What the page shows of every board: { rows: [{ rank, name, v, t, you? }], count, you }.
   * `among`: only these profiles (the lobby).
   */
  view({ period = 'all', profileId = null, among = null } = {}) {
    const weekly = period === 'week', self = profileId ? recordPlayer(profileId) : null;
    const only = among && new Set(among.map(recordPlayer));
    return Object.fromEntries(RECORD_BOARDS.map(({ id }) => {
      const players = this.boards.get(id);
      const order = only ? this._order(id, weekly).filter(player => only.has(player)) : this._order(id, weekly);
      const row = (player, i) => {
        const entry = players.get(player), { v, t } = weekly ? entry.week : entry.best;
        return { rank: i + 1, name: entry.name, v, t, ...(player === self && { you: true }) };
      };
      const at = self ? order.indexOf(self) : -1;
      return [id, { rows: order.slice(0, RECORD_ROWS).map(row), count: order.length, you: at < 0 ? null : row(self, at) }];
    }));
  }

  /** The authoritative events of one tick for one client: a finished Killhouse run. */
  observe(client, snapshot) {
    if (snapshot.t !== 'tick' || snapshot.match?.mode !== 'training' || !client.profileId) return;
    for (const event of snapshot.events || []) {
      if (event.kind !== 'run_finish' || event.id !== client.id || !(event.ms > 0)) continue;
      this.submit('killhouse', client.profileId, this._nameOf(client), { v: Math.round(event.ms) });
    }
  }

  /** A wave this client survived (career-invasion.js decides that). */
  wave(client, { difficulty, team, wave }) {
    if (RECORD_DIFFICULTIES.includes(difficulty)) this.submit(`invasion-${difficulty}`, client.profileId, this._nameOf(client), { v: wave, t: team });
  }

  _nameOf(client) { return client.room?.engine?.entities?.get?.(client.id)?.name || 'PLAYER'; }

  // --- saving -------------------------------------------------------------

  _changed(board, player) {
    this.sorted.clear();
    this.dirty.set(`${board} ${player}`, [board, player]);
    this.timer ??= setTimeout(() => { this.flush().catch(() => {}); }, SAVE_DELAY_MS);
    this.timer.unref?.();
  }

  _drop(board, player) {
    if (this.boards.get(board).delete(player)) this._changed(board, player);
  }

  /** A failed save keeps its rows for the next one. Records never stop the game or a career. */
  flush() {
    clearTimeout(this.timer);
    this.timer = null;
    if (!this.dirty.size) return this.saving;
    const rows = [...this.dirty.values()].map(([board, player]) => ({ board, player, entry: this.boards.get(board).get(player) ?? null }));
    this.dirty.clear();
    this.saving = this.saving.catch(() => {}).then(() => (this.store ? this.store.saveRecords(rows) : this._write())).catch(error => {
      for (const { board, player } of rows) this.dirty.set(`${board} ${player}`, [board, player]);
      console.error('[records] save failed:', error.message);
      throw error;
    });
    return this.saving;
  }

  _write() {
    mkdirSync(path.dirname(this.file), { recursive: true, mode: 0o700 });
    const boards = Object.fromEntries([...this.boards].map(([id, players]) => [id, Object.fromEntries(players)]));
    writeFileSync(`${this.file}.tmp`, JSON.stringify({ version: 1, boards }), { mode: 0o600 });
    renameSync(`${this.file}.tmp`, this.file);
  }

  async dispose() { await this.flush().catch(() => {}); }

  // --- http ---------------------------------------------------------------

  _allowed(key, limit) {
    const now = this.now();
    if (this.yardUse.size > 4096) for (const [name, use] of this.yardUse) if (use.until <= now) this.yardUse.delete(name);
    let use = this.yardUse.get(key);
    if (!use || use.until <= now) this.yardUse.set(key, use = { n: 0, until: now + YARD_WINDOW_MS });
    return ++use.n <= limit;
  }

  /**
   * GET  /api/records?period=all|week[&lobby=1]   every board, and the caller's own place
   * POST /api/records/yard { job, swings, ms, off?, name }   a finished yard job
   * `identify(req, res)` is the caller's career identity, `accountName(req)` the name of a signed-in player,
   * `lobbyOf(profileId)` the profiles in the caller's room.
   */
  async handleHttp(req, res, { identify, accountName, lobbyOf }) {
    const [route, query = ''] = (req.url || '').split('?');
    const method = { '/api/records': 'GET', '/api/records/yard': 'POST' }[route];
    if (!method) return false;
    const reply = (status, payload) => {
      res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify(payload));
      return true;
    };
    if (req.method !== method) return reply(405, { error: 'Method not allowed' });
    if (method === 'GET') {
      const params = new URLSearchParams(query), period = params.get('period') === 'week' ? 'week' : 'all';
      let profileId = null;
      try { profileId = identify(req); } catch { /* the boards are readable without a career */ }
      const among = params.get('lobby') === '1' ? lobbyOf(profileId) : null;
      return reply(200, { period, lobby: !!among, boards: this.view({ period, profileId, among }) });
    }
    if (req.headers['x-vb-career'] !== '1' || req.headers['sec-fetch-site'] === 'cross-site') return reply(403, { error: 'Finish the job in the yard' });
    let body = '';
    try {
      for await (const chunk of req) {
        body += chunk;
        if (body.length > 1024) return reply(413, { error: 'Request too large' });
      }
      const data = JSON.parse(body), entry = yardResult(data);
      if (!entry) return reply(400, { error: 'Not a finished job' });
      const profileId = identify(req, res);
      if (!this._allowed(`a:${req.socket?.remoteAddress}`, YARD_LIMIT.address) || !this._allowed(`p:${profileId}`, YARD_LIMIT.player))
        return reply(429, { error: 'Too many jobs. Try again later' });
      return reply(200, this.submit(entry.board, profileId, accountName(req) || sanitizeName(data.name, 1), entry));
    } catch { return reply(400, { error: 'Not a finished job' }); }
  }
}
