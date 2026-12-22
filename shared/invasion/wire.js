// Wire contract for Iron Choir units, shared by the server encoder and the client decoder.
// snapshot.units = { t: serverTimeMs, rows: [encodeUnit(u), ...] }

export const UNIT_STATE = Object.freeze({
  IDLE: 0, MOVE: 1, WINDUP: 2, ATTACK: 3, SPECIAL: 4,
  STAGGER: 5, JUMP: 6, CLIMB: 7, DYING: 8, SPECIAL2: 9,
});

/** Armor factor on non-explosive, non-weak-point damage. */
export const ARMOR_FACTOR = Object.freeze({ light: 1, medium: 0.6, heavy: 0.25, siege: 0.1 });

/**
 * Bits of a row's flags. leader, disorder, retreat: warbands (units/squads/rules.js SQUAD_FLAG). sized: larger or smaller than
 * its kind without being ascended. act: busy with the wave's litany (extras/litany.js).
 */
export const UNIT_FLAG = Object.freeze({ leader: 1, disorder: 2, retreat: 4, sized: 8, act: 16 });
/** Is this decoded row (or client unit) an ascended one? */
export const isAscended = u => u.scale !== undefined && u.scale !== 1 && !(u.flags & UNIT_FLAG.sized);

const ID_PREFIX = 'choir:';
export const unitIdFor = (n) => ID_PREFIX + n;
export const isUnitId = (id) => typeof id === 'string' && id.startsWith(ID_PREFIX);
export const unitNumber = (id) => Number(id.slice(ID_PREFIX.length));

const POS = 16;
const TURN = 256 / (Math.PI * 2);
const qAngle = (a) => ((Math.round((a || 0) * TURN) % 256) + 256) % 256;
const uAngle = (q) => { const a = q / TURN; return a > Math.PI ? a - Math.PI * 2 : a; };

/**
 * u: { id, code, x, y, z, yaw, state, hp, maxHp, parts, aimYaw, aimPitch, scale?, flags? }. An ascended or resized unit's row has a
 * 12th value, its scale in percent; a unit with flags has a 13th (UNIT_FLAG).
 */
export function encodeUnit(u) {
  const row = [
    unitNumber(u.id), u.code,
    Math.round(u.x * POS), Math.round(u.y * POS), Math.round(u.z * POS),
    qAngle(u.yaw), u.state | 0,
    Math.max(0, Math.min(255, Math.ceil((u.hp / u.maxHp) * 255))),
    u.parts | 0, qAngle(u.aimYaw), qAngle(u.aimPitch),
  ];
  if ((u.scale ?? 1) !== 1 || u.flags) row.push(Math.round((u.scale ?? 1) * 100));
  if (u.flags) row.push(u.flags);
  return row;
}

/** Returns { n, id, code, x, y, z, yaw, state, hp (0..1), parts, aimYaw, aimPitch, scale (1 unless ascended or resized), flags }. */
export function decodeUnit(row, out = {}) {
  out.n = row[0]; out.id = unitIdFor(row[0]); out.code = row[1];
  out.x = row[2] / POS; out.y = row[3] / POS; out.z = row[4] / POS;
  out.yaw = uAngle(row[5]); out.state = row[6]; out.hp = row[7] / 255;
  out.parts = row[8]; out.aimYaw = uAngle(row[9]); out.aimPitch = uAngle(row[10]);
  out.scale = row[11] > 0 ? row[11] / 100 : 1;
  out.flags = row[12] | 0;
  return out;
}
