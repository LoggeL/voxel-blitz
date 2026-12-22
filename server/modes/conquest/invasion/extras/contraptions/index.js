// Extra 'contraptions': what the four machines of structures/kinds/{springplate,thresher,wreckarm,trebuchet}.js need
// beyond their own structure. Hooks are documented in ../index.js.
//   state.x.contraptions = [[structure id, mode, ms, ...], ...]: the rows of setRow (kinds/_contraption.js), sent when one
//   changed and once a second, otherwise absent. Loads in the air belong to the match, not to the trebuchet: they
//   land when it has fallen, too.
import { CONTRAPTION_KINDS, THRESHER } from '../../../../../../shared/invasion/extras/contraptions.js';
import { land, salvage } from '../../structures/kinds/trebuchet.js';

const KEYFRAME_MS = 1000;
const KINDS = new Set(CONTRAPTION_KINDS);

export function create(policy) {
  let flying = [], dirty = true, sentAt = -Infinity, sentTo = '';
  const ctx = () => policy.structures.ctx;
  return {
    reset() { flying = []; dirty = true; sentAt = -Infinity; },
    tick() {
      if (!flying.length) return;
      const now = policy.now, next = [];
      for (const p of flying) {
        const on = now < p.at ? p : land(p.s, ctx(), p);
        if (on) next.push(on);
      }
      flying = next;
    },
    onUnitDead(u, { silent, weapon }) {
      if (!silent && u.def.nav !== 'air') salvage(ctx(), u, weapon === THRESHER.weapon);
    },
    snapshot() {
      const now = policy.now, humans = policy.humanIds?.().join(',') ?? '';
      if (!dirty && humans === sentTo && now - sentAt < KEYFRAME_MS) return null;
      const rows = [];
      for (const s of policy.structures.items.values()) if (KINDS.has(s.kind) && s.data.row) rows.push([s.id, ...s.data.row]);
      dirty = false; sentAt = now; sentTo = humans;
      return rows.length ? rows : null;
    },
    api: {
      changed() { dirty = true; },
      /** A load has left the sling: { s, x, y, z, load, dir, share, left, at, hits, far } (kinds/trebuchet.js). */
      airborne(load) { flying.push(load); },
      get flying() { return flying.length; },
    },
  };
}
