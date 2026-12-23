import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { RecordService, recordPlayer } from '../server/records.js';
import { InvasionCareer } from '../server/career-invasion.js';
import { RECORD_BOARDS, YARD_JOBS, recordBoard, recordText, recordTime, recordWeek, yardResult } from '../shared/records.js';

const directory = mkdtempSync(path.join(os.tmpdir(), 'vb-records-'));
const guest = n => String(n).padStart(64, 'a');
const DAY = 86_400_000;
let now = Date.UTC(2026, 11, 23, 12);
try {
  // Weeks begin on Monday, 00:00 UTC (2026-12-21).
  const monday = Date.UTC(2026, 11, 21);
  assert.equal(recordWeek(monday), recordWeek(monday + 7 * DAY - 1));
  assert.equal(recordWeek(monday - 1), recordWeek(monday) - 1);
  assert.equal(recordTime(41_829), '0:41.82');
  assert.equal(recordText(recordBoard('yard-tower'), { v: 42 }), '0.42 M');
  assert.equal(recordText(recordBoard('yard-concrete'), { v: 1 }), '1 SWING');
  assert.equal(new Set(RECORD_BOARDS.map(b => b.id)).size, RECORD_BOARDS.length);

  const service = await RecordService.create({ directory, now: () => now });
  // Best result per player, ties by the second number, then by who was first.
  assert.deepEqual({ ...service.submit('killhouse', guest(1), 'ANNA', { v: 50_000 }), best: 0 }, { improved: true, rank: 1, count: 1, best: 0 });
  now += 1000;
  service.submit('killhouse', guest(2), 'BEN', { v: 45_000 });
  now += 1000;
  service.submit('killhouse', guest(3), 'CARA', { v: 45_000 });
  const slower = service.submit('killhouse', guest(2), 'BEN', { v: 60_000 });
  assert.equal(slower.improved, false);
  assert.equal(slower.rank, 1);
  assert.equal(slower.best.v, 45_000);
  let board = service.view({ profileId: guest(1) }).killhouse;
  assert.deepEqual(board.rows.map(r => [r.rank, r.name, r.v, !!r.you]), [[1, 'BEN', 45_000, false], [2, 'CARA', 45_000, false], [3, 'ANNA', 50_000, true]]);
  assert.equal(board.you.rank, 3);
  assert.doesNotMatch(JSON.stringify(service.view({ profileId: guest(1) })), /aaaa/, 'no career identity leaves the server');
  // High boards: the higher wave, then the smaller team.
  service.submit('invasion-veteran', guest(1), 'ANNA', { v: 9, t: 3 });
  service.submit('invasion-veteran', guest(2), 'BEN', { v: 9, t: 1 });
  assert.deepEqual(service.view()['invasion-veteran'].rows.map(r => r.name), ['BEN', 'ANNA']);
  // Only the lobby.
  board = service.view({ profileId: guest(1), among: [guest(1), guest(3)] }).killhouse;
  assert.deepEqual(board.rows.map(r => [r.rank, r.name]), [[1, 'CARA'], [2, 'ANNA']]);
  // A new week starts empty, and a slower run than the all-time best counts for it.
  now += 7 * DAY;
  assert.equal(service.view({ period: 'week' }).killhouse.count, 0);
  assert.equal(service.submit('killhouse', guest(2), 'BEN', { v: 48_000 }).improved, false);
  assert.equal(service.view({ period: 'week' }).killhouse.rows[0].v, 48_000);
  assert.equal(service.view().killhouse.rows[0].v, 45_000);
  // A guest's records move to the account, the better one stays.
  const account = `account:${'b'.repeat(32)}`;
  service.submit('killhouse', account, 'BEN_ACCOUNT', { v: 47_000 });
  service.adopt(guest(2), account);
  board = service.view({ profileId: account }).killhouse;
  assert.equal(board.count, 3);
  assert.equal(board.you.v, 45_000);
  assert.equal(service.submit('nonsense', guest(1), 'ANNA', { v: 1 }), null);
  assert.equal(service.submit('killhouse', null, 'ANNA', { v: 1 }), null);

  // Killhouse runs come from the server's own event, for its runner only.
  const client = { id: 'p1', profileId: guest(4), room: { engine: { entities: new Map([['p1', { name: 'DORA' }]]) } } };
  const tick = (mode, id) => ({ t: 'tick', match: { mode }, events: [{ kind: 'run_finish', id, ms: 30_000.4 }] });
  service.observe(client, tick('fun', 'p1'));
  service.observe(client, tick('training', 'p2'));
  assert.equal(service.view({ profileId: guest(4) }).killhouse.you, null);
  service.observe(client, tick('training', 'p1'));
  assert.deepEqual(service.view({ profileId: guest(4) }).killhouse.you, { rank: 1, name: 'DORA', v: 30_000, t: 0, you: true });

  // Invasion waves come from the career's own judgement of a survived wave.
  const invasion = new InvasionCareer(), seen = {};
  invasion.onWave = (who, wave) => service.wave(who, wave);
  const wave = (n, phase) => ({ now: n, match: { mode: 'conquest', phase: 'live', conquest: { invasion: { wave: 3, waves: 12, phase, difficulty: 'nightmare', x: { encore: { team: 2 } } } } } });
  client.room.engine.mode = { policy: {} };
  invasion.step(client, wave(1000, 'assault'), seen, { active: true, delta: 120_000 });
  invasion.step(client, wave(2000, 'build'), seen, { active: false, delta: 50 });
  assert.deepEqual(service.view({ profileId: guest(4) })['invasion-nightmare'].you, { rank: 1, name: 'DORA', v: 3, t: 2, you: true });

  // The yard: only results a hammer can reach.
  assert.deepEqual(yardResult({ job: 'concrete', swings: 3, ms: 9000 }), { board: 'yard-concrete', v: 3, t: 9000 });
  assert.deepEqual(yardResult({ job: 'bridge', swings: 5, ms: 9000 }), { board: 'yard-bridge', v: 9000, t: 5 });
  assert.deepEqual(yardResult({ job: 'tower', swings: 1, ms: 5000, off: 12 }), { board: 'yard-tower', v: 12, t: 1 });
  for (const bad of [null, {}, { job: 'concrete', swings: 1, ms: 9000 }, { job: 'concrete', swings: 9, ms: 900 }, { job: 'concrete', swings: 3.5, ms: 9000 },
    { job: 'tower', swings: 1, ms: 5000 }, { job: 'tower', swings: 1, ms: 5000, off: 251 }, { job: 'tower', swings: 1, ms: 200, off: 1 }, { job: 'x', swings: 3, ms: 9000 }])
    assert.equal(yardResult(bad), null, JSON.stringify(bad));

  // The routes.
  const access = { identify: (_, res) => (res ? guest(7) : guest(1)), accountName: () => null, lobbyOf: () => null };
  const call = async (method, url, body = '', headers = { 'x-vb-career': '1' }) => {
    const req = Object.assign(Readable.from(body ? [body] : []), { method, url, headers, socket: { remoteAddress: '::1' } });
    const res = { writeHead(status) { this.status = status; }, end(text) { this.body = JSON.parse(text); } };
    const handled = await service.handleHttp(req, res, access);
    return { handled, status: res.status, body: res.body };
  };
  assert.equal((await call('GET', '/api/other')).handled, false);
  const read = await call('GET', '/api/records?period=week');
  assert.equal(read.status, 200);
  assert.equal(read.body.period, 'week');
  assert.equal(Object.keys(read.body.boards).length, RECORD_BOARDS.length);
  const job = JSON.stringify({ job: 'concrete', swings: 3, ms: 9000, name: '  EVA\u202e ' });
  assert.equal((await call('POST', '/api/records/yard', job, {})).status, 403);
  assert.equal((await call('POST', '/api/records/yard', '{"job":"concrete"}')).status, 400);
  assert.equal((await call('POST', '/api/records/yard', 'x'.repeat(2000))).status, 413);
  assert.equal((await call('GET', '/api/records/yard')).status, 405);
  const posted = await call('POST', '/api/records/yard', job);
  assert.deepEqual([posted.status, posted.body.rank, posted.body.count, posted.body.improved], [200, 1, 1, true]);
  assert.equal(service.view()['yard-concrete'].rows[0].name, 'EVA');
  let last;
  for (let i = 0; i < 61; i++) last = await call('POST', '/api/records/yard', job);
  assert.equal(last.status, 429, 'one player cannot flood a board');

  // Saved, read again, hashed; a damaged file is put aside and never overwritten.
  await service.dispose();
  const file = path.join(directory, 'records.json'), text = readFileSync(file, 'utf8');
  assert.ok(text.includes(recordPlayer(guest(1))) && !text.includes(guest(1)));
  const again = await RecordService.create({ directory, now: () => now });
  assert.deepEqual(again.view({ profileId: account }), service.view({ profileId: account }));
  writeFileSync(file, '{"boards":');
  const error = console.error;
  console.error = () => {};
  const empty = await RecordService.create({ directory, now: () => now });
  console.error = error;
  assert.equal(empty.view().killhouse.count, 0);
  assert.ok(readdirSync(directory).some(name => name.startsWith('records.json.damaged-')));
  // A failed save keeps its rows.
  const rows = [];
  let fail = true;
  const store = { loadRecords: async () => [{ board: 'killhouse', player: recordPlayer(guest(1)), entry: { name: 'ANNA', best: { v: 1000, t: 0, at: 1 } } }, { board: 'gone', player: 'x', entry: {} }],
    saveRecords: async list => { if (fail) throw new Error('down'); rows.push(...list); } };
  const stored = await RecordService.create({ directory, store, now: () => now });
  assert.equal(stored.view().killhouse.rows[0].v, 1000);
  stored.submit('killhouse', guest(1), 'ANNA', { v: 900 });
  console.error = () => {};
  await assert.rejects(stored.flush());
  console.error = error;
  fail = false;
  await stored.dispose();
  assert.equal(rows.at(-1).entry.best.v, 900);
} finally { rmSync(directory, { recursive: true, force: true }); }
assert.equal(YARD_JOBS.length, 6);
console.log('records: boards, weeks, lobby, guest adoption, authoritative sources, yard limits, routes and saving passed');
