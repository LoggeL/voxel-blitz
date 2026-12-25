// Invasion client actions. They travel on the buy frame as strings
// ({t:'buy', weapon}); this is the one parser and formatter of both sides.
//
//   inv:ready
//   inv:build:<kind>:<x>:<y>:<z>:<facing>
//   inv:repair:<structureId>
//   inv:sell:<structureId>
//   inv:mod:<structureId>:<1|2>  mount a field module on a gun (tower-mods.js)
//   inv:rebuild                 repair and rebuild the front line (build phase)
//   inv:level:<x>:<y>:<z>       fill the crater and clear the rubble there (earthworks.js)
//   inv:call:<callId>:<x>:<y>:<z>:<yaw256>
//   inv:x:<extra>:<verb>[:<arg>...]   an action of one extra, at most five arguments (server/modes/conquest/invasion/extras/)
//   inv:debug:<command>[:<arg>]

const MAX_LENGTH = 96;
const WORD = /^[a-z][a-z0-9_]{0,31}$/;
const ID = /^[\w-]{1,48}$/;
const ARG = /^[\w.-]{1,24}$/;
const INT = /^-?\d{1,5}$/;

export const INVASION_DEBUG_COMMANDS = Object.freeze(['rocket', 'wreck', 'wave', 'skip', 'spawn', 'supply', 'line', 'killall', 'tp', 'god', 'spawnat', 'elite', 'build', 'push', 'lose', 'pod', 'blow', 'stray', 'barrage', 'x']);

const int = text => (INT.test(text) ? Number(text) : null);

/** `{type, ...}` of an action string, or null when it is not a valid one. */
export function parseInvasionAction(raw) {
  if (typeof raw !== 'string' || raw.length > MAX_LENGTH || !raw.startsWith('inv:')) return null;
  const [, type, ...rest] = raw.split(':');
  switch (type) {
    case 'ready':
    case 'rebuild':
      return rest.length === 0 ? { type } : null;
    case 'build': {
      if (rest.length !== 5 || !WORD.test(rest[0])) return null;
      const [x, y, z, facing] = rest.slice(1).map(int);
      // null >= 0: an unparsed number has to be caught before the range check.
      if ([x, y, z, facing].some(n => n === null || n < 0) || facing > 3) return null;
      return { type, kind: rest[0], x, y, z, facing };
    }
    case 'level': {
      if (rest.length !== 3) return null;
      const [x, y, z] = rest.map(int);
      return [x, y, z].some(n => n === null || n < 0) ? null : { type, x, y, z };
    }
    case 'repair':
    case 'sell':
      return rest.length === 1 && ID.test(rest[0]) ? { type, id: rest[0] } : null;
    case 'mod':
      return rest.length === 2 && ID.test(rest[0]) && (rest[1] === '1' || rest[1] === '2') ? { type, id: rest[0], slot: Number(rest[1]) } : null;
    case 'call': {
      if (rest.length !== 5 || !WORD.test(rest[0])) return null;
      const [x, y, z, yaw] = rest.slice(1).map(int);
      if ([x, y, z, yaw].some(n => n === null || n < 0) || yaw > 255) return null;
      return { type, id: rest[0], x, y, z, yaw };
    }
    case 'x':
      return rest.length >= 2 && rest.length <= 7 && WORD.test(rest[0]) && WORD.test(rest[1]) && rest.slice(2).every(arg => ARG.test(arg))
        ? { type, id: rest[0], verb: rest[1], args: rest.slice(2) } : null;
    case 'debug': {
      if (rest.length < 1 || rest.length > 2 || !INVASION_DEBUG_COMMANDS.includes(rest[0])) return null;
      if (rest.length === 2 && !/^[\w-]{1,48}$/.test(rest[1])) return null;
      return { type, command: rest[0], arg: rest.length === 2 ? rest[1] : null };
    }
    default:
      return null;
  }
}

/** The wire string of an action (the inverse of parseInvasionAction). */
export function formatInvasionAction(action) {
  const n = value => Math.floor(value);
  switch (action?.type) {
    case 'ready': return 'inv:ready';
    case 'rebuild': return 'inv:rebuild';
    case 'build': return `inv:build:${action.kind}:${n(action.x)}:${n(action.y)}:${n(action.z)}:${n(action.facing)}`;
    case 'level': return `inv:level:${n(action.x)}:${n(action.y)}:${n(action.z)}`;
    case 'repair': return `inv:repair:${action.id}`;
    case 'sell': return `inv:sell:${action.id}`;
    case 'mod': return `inv:mod:${action.id}:${action.slot}`;
    case 'call': return `inv:call:${action.id}:${n(action.x)}:${n(action.y)}:${n(action.z)}:${n(action.yaw ?? 0) & 255}`;
    case 'x': return `inv:x:${[action.id, action.verb, ...(action.args ?? [])].join(':')}`;
    case 'debug': return `inv:debug:${action.command}${action.arg != null && action.arg !== '' ? `:${action.arg}` : ''}`;
    default: return null;
  }
}
