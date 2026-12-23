/**
 * Team pings for the team modes without a comms system of their own: Team
 * Deathmatch, Search and Destroy and Bastion (docs/pings.md). Pure data and
 * wire helpers shared by the server (server/sim/pings.js) and the client
 * (public/js/ui/team-pings.js). Conquest keeps shared/conquest-comms.js;
 * Titanfall and TTT have no pings.
 */

/** Wire order: a row carries an index into this list, so new kinds are only ever appended. */
export const PING_KINDS = Object.freeze(['enemy', 'place', 'site', 'bomb', 'going', 'help', 'defend', 'repair', 'yes', 'no']);

/** Marker caption and feed text. `site` appends its letter. */
export const PING_LABELS = Object.freeze({
  enemy: 'ENEMY HERE', place: 'LOOK HERE', site: 'BOMB SITE', bomb: 'BOMB HERE', going: 'GOING HERE',
  help: 'NEED HELP', defend: 'DEFEND HERE', repair: 'REPAIR HERE', yes: 'YES', no: 'NO',
});

/** Answers: a line in the feed, no marker. */
export const PING_ANSWERS = Object.freeze(['yes', 'no']);

/** The rose per mode, clockwise from the top. A mode without an entry has no pings. */
export const PING_ROSES = Object.freeze({
  tdm: Object.freeze(['enemy', 'going', 'defend', 'help', 'yes', 'no']),
  snd: Object.freeze(['enemy', 'going', 'defend', 'help', 'yes', 'no']),
  bastion: Object.freeze(['enemy', 'going', 'repair', 'help', 'yes', 'no']),
});

export const PING_RULES = Object.freeze({
  // A mark stays this long; an answer's row only has to reach everyone once.
  markMs: 6000,
  helpMs: 10000,
  answerMs: 1500,
  // At most this often per player, and at most `burst` within `burstMs`.
  cooldownMs: 900,
  burst: 4,
  burstMs: 8000,
  // How far the crosshair reaches (m) and how far off its target it may be (rad past the target's outline).
  range: 160,
  aimRad: 0.03,
  // A bot this close to a call for help or a defend mark walks there, at most `helpers` per call.
  helpRange: 45,
  helpArrive: 4,
  helpers: 2,
});

export function hasPings(mode) { return Object.hasOwn(PING_ROSES, String(mode)); }

export function pingLabel(kind, note = '') {
  return note ? `${PING_LABELS[kind] ?? ''} ${note}` : PING_LABELS[kind] ?? '';
}

/** How long a ping of `kind` lives (ms). */
export function pingLife(kind) {
  return PING_ANSWERS.includes(kind) ? PING_RULES.answerMs : kind === 'help' ? PING_RULES.helpMs : PING_RULES.markMs;
}

const round = value => Math.round(value * 100) / 100;

/** Wire row `[seq, kind, by, leftMs, x, y, z, note]`; an answer ends after `leftMs`, a mark has a place. */
export function pingRow(ping, now) {
  const head = [ping.seq, PING_KINDS.indexOf(ping.kind), ping.by, Math.max(0, Math.round(ping.until - now))];
  if (!ping.at) return head;
  head.push(round(ping.at.x), round(ping.at.y), round(ping.at.z));
  if (ping.note) head.push(ping.note);
  return head;
}

/** `{t:'pings', l:[row, ...]}` to plain pings; rows this client does not understand are left out. */
export function readPings(message) {
  const out = [];
  for (const row of Array.isArray(message?.l) ? message.l : []) {
    if (!Array.isArray(row)) continue;
    const [seq, index, by, left, x, y, z, note] = row;
    const kind = PING_KINDS[index];
    if (!kind || !Number.isSafeInteger(seq) || !Number.isFinite(left)) continue;
    const answer = PING_ANSWERS.includes(kind);
    if (!answer && ![x, y, z].every(Number.isFinite)) continue;
    out.push({ seq, kind, by: String(by), left, at: answer ? null : { x, y, z }, note: typeof note === 'string' ? note.slice(0, 2) : '' });
  }
  return out;
}
