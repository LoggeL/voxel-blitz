// The scene of the match: the one moment the whole room sees before the result.
// The server scores and records it (server/sim/match-scene.js); the client plays it
// through the killcam (public/js/player/match-scene.js). This file is their contract:
// what counts, how long it runs, the wire's number format and the line on screen.
import { ANNOUNCER_CUES, MULTIKILL_WINDOW_MS } from './announcer.js';

/** Modes that show a scene (Conquest's Invasion variant does not). Fun has no match end today, so it never does. */
export const SCENE_MODES = Object.freeze(['tdm', 'fun', 'gungame', 'conquest', 'snd']);

export const SCENE = Object.freeze({
  /** Recorded history, and how often a pose is kept (every n-th 60 Hz tick). */
  ringMs: 8200, everyTicks: 2,
  /** A scene runs from `leadMs` before its first kill (at most `spanMs` before the last) to `tailMs` after the last. */
  leadMs: 2200, spanMs: 5800, minLeadMs: 4000, tailMs: 1200,
  /** The match's last blow lands in the live view first. */
  beatMs: 1000,
  /** Terrain, bodies and hulls are kept this close (m) to the line between the player and their victims. */
  terrainRadius: 56, bodyRadius: 70, hullRadius: 130,
  /** More changed voxels than this around the scene since it happened: it is given up. */
  maxChangedCells: 8000,
  maxBytes: 150_000,
  /** The result is on screen at least this long before the next match starts, longer with a map to vote on. */
  resultMs: 2000, voteMs: 6000,
});

/**
 * What a moment is worth. The best merit counts in full and names the scene, every further one
 * adds `extra`. Under `enough` there is no scene. `human` only breaks close calls.
 */
export const SCENE_SCORES = Object.freeze({
  enough: 40, extra: 15, human: 15,
  multi: Object.freeze({ 2: 30, 3: 60, 4: 80, 5: 100, 6: 120 }),
  final: 40,
  long: Object.freeze({ from: 100, base: 40, perMetre: 0.25, max: 95 }),
  // A crewed hull destroyed by someone on foot, by its handling; each crew member adds `crew`.
  hull: Object.freeze({ tracked: 60, rotor: 70, fixedwing: 80, wheeled: 30, boat: 30, crew: 10 }),
  collapse: Object.freeze({ 2: 60, 3: 85, 4: 110 }),
  // Seconds left on the bomb: [up to, worth].
  defuse: Object.freeze([[1, 100], [3, 70], [8, 40]]),
});

/** The worth of `count` in a table of whole numbers (more than the last entry counts as the last). */
export function countScore(table, count) {
  let score = 0;
  for (const key in table) if (count >= +key) score = table[key];
  return score;
}

export function longScore(dist) {
  const rule = SCENE_SCORES.long;
  return dist >= rule.from ? Math.min(rule.max, rule.base + (dist - rule.from) * rule.perMetre) : 0;
}

export function defuseScore(seconds) {
  return SCENE_SCORES.defuse.find(([upTo]) => seconds <= upTo)?.[1] ?? 0;
}

/** Kills this close together belong to one moment, as in the announcer's calls. */
export const SCENE_CHAIN_MS = MULTIKILL_WINDOW_MS;

const HULL_NAMES = Object.freeze({ jeep: 'JEEP', jeep_at: 'MISSILE JEEP', tank: 'TANK', aa: 'MOBILE AA', helicopter: 'HELICOPTER',
  transport: 'TRANSPORT', plane: 'JET', boat: 'PATROL BOAT', artillery: 'ROCKET TRUCK' });
const MULTI_NAMES = Object.freeze({ 2: 'doublekill', 3: 'triplekill', 4: 'multikill', 5: 'ultrakill', 6: 'monsterkill' });

/** What the player did, for the line on screen. `value`: kills, metres, victims, seconds left or the hull type. */
export function sceneDeed(kind, value) {
  if (kind === 'multi') return MULTI_NAMES[value] ? ANNOUNCER_CUES[MULTI_NAMES[value]].label.toUpperCase() : `${value} KILLS`;
  if (kind === 'long') return `${Math.round(value)} M`;
  if (kind === 'hull') return `${HULL_NAMES[value] ?? 'VEHICLE'} DESTROYED`;
  if (kind === 'collapse') return `${value} CAUGHT IN THE COLLAPSE`;
  if (kind === 'defuse') return `DEFUSED WITH ${Math.max(0.1, value).toFixed(1)} S LEFT`;
  return 'FINAL KILL';
}

// --- wire numbers ----------------------------------------------------------
// A series of whole numbers as text: each value's difference to the one before it, zigzag,
// in base-32 digits with a continuation bit (so a difference up to 15 takes one character).
// '!n' stands for n unchanged values. A body standing still costs a few characters.

const DIGITS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const VALUE_OF = new Map([...DIGITS].map((digit, i) => [digit, i]));

function digits(n) {
  let out = '';
  do { const low = n % 32; n = Math.floor(n / 32); out += DIGITS[n ? low + 32 : low]; } while (n);
  return out;
}

export function encodeSeries(values) {
  let out = '', last = 0, same = 0;
  const flush = () => { if (same) out += same > 2 ? `!${digits(same)}` : 'A'.repeat(same); same = 0; };
  for (let i = 0; i < values.length; i++) {
    const step = values[i] - last;
    last = values[i];
    if (!step) { same++; continue; }
    flush();
    out += digits(step < 0 ? -2 * step - 1 : 2 * step);
  }
  flush();
  return out;
}

/** `limit` bounds what a damaged text may ask for. */
export function decodeSeries(text, limit = 1 << 20) {
  const out = [];
  let last = 0, i = 0;
  const number = () => {
    let n = 0, scale = 1;
    for (;;) {
      const digit = VALUE_OF.get(text[i++]);
      if (digit === undefined) throw new RangeError('match scene: damaged series');
      n += (digit % 32) * scale;
      if (digit < 32) return n;
      scale *= 32;
    }
  };
  while (i < text.length) {
    let same = 0;
    if (text[i] === '!') { i++; same = number(); }
    else { const z = number(); last += z % 2 ? -(z + 1) / 2 : z / 2; same = 1; }
    if (out.length + same > limit) throw new RangeError('match scene: series too long');
    while (same-- > 0) out.push(last);
  }
  return out;
}

/** Voxels `{ i, v, s? }` as three series; a shape code is listed once and named by its place. */
export function encodeCells(cells) {
  const codes = [], at = [], which = [];
  cells.forEach((cell, k) => {
    if (!cell.s) return;
    let code = codes.indexOf(cell.s);
    if (code < 0) code = codes.push(cell.s) - 1;
    at.push(k); which.push(code);
  });
  return { i: encodeSeries(cells.map(cell => cell.i)), v: encodeSeries(cells.map(cell => cell.v)),
    ...(at.length ? { codes, at: encodeSeries(at), s: encodeSeries(which) } : {}) };
}

export function decodeCells(wire) {
  const values = decodeSeries(wire.v);
  const cells = decodeSeries(wire.i).map((i, k) => ({ i, v: values[k] }));
  if (wire.at) {
    const which = decodeSeries(wire.s);
    decodeSeries(wire.at).forEach((k, n) => { cells[k].s = wire.codes[which[n]]; });
  }
  return cells;
}

/** Numbers of a body's pose, in ring order: [row key, steps per unit]. `flags`, `hold` and `held` are packed. */
export const BODY_SERIES = Object.freeze([['x', 100], ['y', 100], ['z', 100], ['yaw', 1000], ['pitch', 1000], ['flags', 1], ['weapon', 1],
  ['hp', 1], ['adsT', 100], ['scopeZoom', 10], ['proneT', 100], ['leanT', 100], ['moveSpeed', 10], ['charge', 100], ['quarryBlock', 1],
  ['hold', 1], ['held', 100]]);
/** Bits of `flags`; the first is `state === 'alive'`. */
export const BODY_FLAGS = Object.freeze(['alive', 'firing', 'ads', 'reloading', 'deploying', 'grenadeHandling', 'crouch', 'grounded',
  'vaulting', 'swimming']);
/** Numbers of a hull row that move between frames; everything else on HULL_FACTS is sent when it changes. */
export const HULL_SERIES = Object.freeze([['x', 100], ['y', 100], ['z', 100], ['yaw', 1000], ['pitch', 1000], ['roll', 1000], ['speed', 10],
  ['turretYaw', 1000], ['turretPitch', 1000], ['leftTrackSpeed', 10], ['rightTrackSpeed', 10], ['visualSteer', 100], ['vx', 10], ['vy', 10],
  ['vz', 10], ['rotorSpeed', 100], ['collective', 100], ['throttle', 100], ['enginePower', 100], ['ab', 100], ['hp', 1], ['wreckAge', 10]]);
export const HULL_FACTS = Object.freeze(['team', 'engineOn', 'grounded', 'gearDown', 'stalled', 'seatOccupants', 'occupantId', 'st', 'rail', 'upg']);
