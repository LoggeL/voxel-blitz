/**
 * The GRAVITY ENGINE (shared/invasion/units/gravitor.js): the machine a litany hangs on, over the middle fabricator of the
 * front line. The dome of that fabricator covers it. While the litany lasts it is put up as soon as there is a fabricator to
 * carry it, and it moves on with the front; broken, or with its fabricator blown up, it takes the litany with it.
 *
 *   create(kit, broken)   broken(engine unit) once, when soldiers brought it down
 *   snapshot()            { e: id of the fabricator, o: 1 while its core is open } or nothing
 *
 * fx: ['banner', ...] rows only.
 */
import { SHIELD_STATE } from '../../../../../../shared/invasion/fabricator.js';
import { UNIT_STATE } from '../../../../../../shared/invasion/wire.js';

export const ENGINE = Object.freeze({
  type: 'gravitor',
  /** Metres over the base of the fabricator: above its spires, where the beacon begins. */
  rise: 18.5,
  /** Where it hangs is said after the callout of the wave and the one of its rule. */
  sayMs: 9500,
  /** Its core is open: said at most this often. */
  openMs: 25000,
});
const WORDS = Object.freeze({ north: 'NORTHERN', center: 'MIDDLE', south: 'SOUTHERN' });

export function create({ policy, units }, broken) {
  let on = false, unit = null, forge = null, sayAt = 0, told = false, saidOpen = -Infinity;

  const banner = (key, title, detail, tone, ms, priority, at = forge) =>
    policy.fx.push(['banner', key, title, detail, tone, ms, at.x, at.z, 0, priority]);
  const find = id => policy.outposts?.list().find(r => r.id === id) ?? null;

  /** The fabricator of the front line that carries it: the middle one, else the one nearest to the post. */
  function carrier() {
    const post = policy.lines.objective?.() ?? null, line = policy.lines.front;
    const standing = (policy.outposts?.list() ?? []).filter(r => r.alive && r.line === line);
    const off = r => (r.side === 'center' ? -1 : post ? Math.hypot(r.x - post.x, r.z - post.z) : 0);
    return standing.sort((a, b) => off(a) - off(b))[0] ?? null;
  }

  function raise() {
    forge = carrier();
    if (!forge) return;
    const { id, x, y, z } = forge;
    unit = units.spawn(ENGINE.type, x, y + ENGINE.rise, z, { yaw: Math.PI / 2, elite: false, force: true,
      data: { covered: () => policy.outposts.defence(id)?.state === SHIELD_STATE.UP } });
  }

  function drop() {
    const u = unit;
    unit = forge = null;
    if (u?.alive) units.kill(u, { silent: true });
  }

  return {
    start() { drop(); on = true; sayAt = policy.now + ENGINE.sayMs; told = false; saidOpen = -Infinity; raise(); },
    stop() { on = false; drop(); },
    reset() { on = false; unit = forge = null; },
    is: u => !!unit && u === unit,

    tick() {
      if (!on) return;
      if (!unit) { raise(); return; }
      // The front moved: the engine goes with it. Blown up under it: it comes down, and that counts.
      const base = find(forge.id);
      if (!base?.alive) {
        if (base && base.line === policy.lines.front && policy.outposts.closedSides(base.line).includes(base.side)) units.kill(unit, { weapon: 'fall' });
        else drop();
        return;
      }
      const now = policy.now, open = unit.state === UNIT_STATE.IDLE;
      if (now < sayAt) return;
      if (open && now >= saidOpen + ENGINE.openMs) {
        saidOpen = now;
        banner('litany:open', 'GRAVITY ENGINE OPEN', 'SHOOT THE ORANGE CORE OVER THE FABRICATOR', 'own', 4600, 4);
      } else if (!open && !told) {
        banner('litany:engine', 'GRAVITY ENGINE', `OVER THE ${WORDS[forge.side] ?? 'NEAREST'} FABRICATOR · BREAK THE PYLONS, THEN THE ENGINE`, 'warn', 5600, 3);
      }
      told = true;
    },

    /** The engine is dead: true when that ended the litany. Swept away with everything else (a debug jump), it is only gone. */
    dead(u, { silent = false, killer = null, weapon = '' } = {}) {
      if (!on || u !== unit) return false;
      if (silent || !(killer || weapon)) { unit = forge = null; return false; }
      const at = forge, paid = broken(u);
      banner('litany:down', 'GRAVITY ENGINE DOWN', `EVERYTHING FALLS · +${paid} SUPPLY`, 'own', 4600, 5, at);
      return true;
    },

    snapshot: () => (unit && forge ? { e: forge.id, o: unit.state === UNIT_STATE.IDLE ? 1 : 0 } : null),
    get unit() { return unit; },
  };
}
