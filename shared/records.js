// The boards of the RECORDS page and the jobs of the demolition yard. Read by the server, the menu and the yard.

/** ISO weeks start on Monday, 00:00 UTC. The number only has to change with the week. */
export const recordWeek = now => Math.floor((now / 86_400_000 + 3) / 7);

export const RECORD_ROWS = 10;
export const RECORD_DIFFICULTIES = Object.freeze(['recruit', 'veteran', 'nightmare']);

/**
 * One job per site of the yard. `unit` is what counts, lower is better:
 *   swings  hammer swings, then the time
 *   time    the time, then the swings
 *   metres  distance from the mark (in centimetres), then the swings
 * `least` is the fewest swings the job can be done with, and the server refuses less.
 */
export const YARD_JOBS = Object.freeze([
  { id: 'concrete', name: 'LEVEL THE HALL', task: 'BRING DOWN ALL FOUR FLOORS', unit: 'swings', least: 2 },
  { id: 'glass', name: 'NO PANE LEFT', task: 'BREAK EVERY PANE OF THE TICKET HALL', unit: 'swings', least: 3 },
  { id: 'timber', name: 'CLOSE THE KIOSK', task: 'BRING DOWN THE ROOF AND THE WHOLE SHUTTER', unit: 'swings', least: 1 },
  { id: 'canopy', name: 'HALF A HALL', task: 'DROP BOTH CANOPIES, KEEP THE TICKET HALL', unit: 'swings', least: 1 },
  { id: 'tower', name: 'ON THE MARK', task: 'DROP THE TOWER CAB ON THE MARK', unit: 'metres', least: 1 },
  { id: 'bridge', name: 'MIND THE GAP', task: 'BREAK ALL FIVE FLOOR PANES, FAST', unit: 'time', least: 1 },
].map(job => Object.freeze(job)));
/** How far from the middle of the mark the cab may come down, in centimetres. */
export const YARD_MARK = Object.freeze({ x: 20.9, z: 4.6, radius: 2.5 });
/** One swing of the hammer, and the time to the blow (public/js/demolition/hammer.js). */
export const YARD_SWING_MS = 760;
export const YARD_LIMITS = Object.freeze({ swings: 400, ms: 20 * 60_000 });

const board = (id, group, label, order, unit) => Object.freeze({ id, group, label, order, unit });
export const RECORD_BOARDS = Object.freeze([
  board('killhouse', 'killhouse', '', 'low', 'time'),
  ...RECORD_DIFFICULTIES.map(d => board(`invasion-${d}`, 'invasion', d.toUpperCase(), 'high', 'wave')),
  ...YARD_JOBS.map(job => board(`yard-${job.id}`, 'yard', job.name, 'low', job.unit)),
]);
const BY_ID = new Map(RECORD_BOARDS.map(entry => [entry.id, entry]));
export const recordBoard = id => BY_ID.get(id) ?? null;

/** Order of two results { v, t } of a board: `t` breaks a tie, lower first. Negative: `a` is ahead. */
export function compareResults(entry, a, b) {
  return (entry.order === 'high' ? b.v - a.v : a.v - b.v) || a.t - b.t;
}

const two = n => String(n).padStart(2, '0');
/** 0:41.82 */
export function recordTime(ms) {
  const hundredths = Math.max(0, Math.floor(ms / 10));
  return `${Math.floor(hundredths / 6000)}:${two(Math.floor(hundredths / 100) % 60)}.${two(hundredths % 100)}`;
}
/** What a result reads as in its board. */
export function recordText(entry, { v }) {
  if (entry.unit === 'time') return recordTime(v);
  if (entry.unit === 'metres') return `${(v / 100).toFixed(2)} M`;
  if (entry.unit === 'swings') return `${v} ${v === 1 ? 'SWING' : 'SWINGS'}`;
  return `WAVE ${v}`;
}
export const RECORD_HEADINGS = Object.freeze({ time: 'BEST TIME', wave: 'HIGHEST WAVE', swings: 'FEWEST SWINGS', metres: 'CLOSEST TO THE MARK' });
export const RECORD_COLUMNS = Object.freeze({ time: 'TIME', wave: 'WAVE', swings: 'SWINGS', metres: 'OFF BY' });

/**
 * The result { board, v, t } of a finished yard job, or null for one that cannot be real. The yard runs in the
 * browser alone, so this only catches what no hammer can do. It is no proof.
 */
export function yardResult(value) {
  const job = YARD_JOBS.find(entry => entry.id === value?.job);
  const { swings, ms, off } = value ?? {};
  if (!job || !Number.isSafeInteger(swings) || !Number.isSafeInteger(ms)) return null;
  if (swings < job.least || swings > YARD_LIMITS.swings || ms > YARD_LIMITS.ms || ms < (swings - 1) * YARD_SWING_MS) return null;
  if (job.unit === 'metres') {
    // The tower takes more than two seconds to come to rest.
    if (!Number.isSafeInteger(off) || off < 0 || off > YARD_MARK.radius * 100 || ms < 2000) return null;
    return { board: `yard-${job.id}`, v: off, t: swings };
  }
  return { board: `yard-${job.id}`, ...(job.unit === 'time' ? { v: ms, t: swings } : { v: swings, t: ms }) };
}
