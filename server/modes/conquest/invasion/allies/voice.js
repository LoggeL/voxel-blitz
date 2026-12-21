// What the squad says on the radio card (public/js/invasion/radio/): `ally` effects,
//   ['ally', bot id, line, listener id | '', ...args]
// rarely: one line in voiceEveryMs for everyone, the same line not again for
// voiceLineMs. An answer to a player's own order goes out at once, to that player only.
import { flat, isHeavy } from './rules.js';

const SIGHT_MEMORY_MS = 60000;

export function createVoice(squad) {
  const { policy, engine, rules } = squad;
  let lastAt = -Infinity;
  const lines = new Map();   // line key -> time
  const heavies = new Map(); // unit type -> time it was last called

  function humansNear(p, reach) {
    for (const e of engine.entities.values()) if (!e.bot && !e.npcRole && e.state === 'alive' && flat(e, p) < reach) return true;
    return false;
  }

  /** `to`: an answer to this player. Returns true when it went out. */
  function say(bot, line, { to = null, args = [], key = line, every = rules.voiceLineMs } = {}) {
    const now = engine.now;
    if (now - (lines.get(key) ?? -Infinity) < (to ? 2500 : every)) return false;
    if (!to && now - lastAt < rules.voiceEveryMs) return false;
    lines.set(key, now);
    lastAt = now;
    policy.fx.push(['ally', String(bot.id ?? bot), line, to ? String(to) : '', ...args]);
    return true;
  }

  return {
    say, humansNear,
    /** A bot has a new target: armour nobody called for a while is worth a word. */
    sighted(p, u) {
      if (!isHeavy(u.def) || u.def.boss) return;
      const now = engine.now;
      if (now - (heavies.get(u.type) ?? -Infinity) < SIGHT_MEMORY_MS) return;
      const post = policy.lines.frontLine()?.def.post;
      const off = post ? u.z - post.z : 0;
      if (say(p, 'heavy', { args: [u.type, off < -25 ? 'north' : off > 25 ? 'south' : 'center'], every: 15000 })) heavies.set(u.type, now);
    },
    reset() { lastAt = -Infinity; lines.clear(); heavies.clear(); },
  };
}
