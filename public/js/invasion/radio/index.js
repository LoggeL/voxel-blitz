/**
 * Commander radio: LONGWATCH ACTUAL comments on the match in short subtitles. The line of text is shared with the
 * callouts of the HUD and the extras (../voice.js): one of them speaks at a time, and never both about the same thing.
 *   lines.js     the script (variants, tone, priority per line id)
 *   queue.js     priority queue and rate limiting
 *   triggers.js  match state, inv_fx and first sightings -> lines
 *   card.js      that line of text
 *   pings.js     markers of the orders the players gave the allied squad
 * The hook contract is documented at the top of ../index.js. `options` exists for tools/invasion/radio-test.mjs.
 */
import { RadioQueue } from './queue.js';
import { RadioTriggers } from './triggers.js';
import { RadioCard } from './card.js';
import { SquadPings } from './pings.js';
import { decodeConquestPlayer } from '../../../../shared/conquest-contract.js';

/** How often the units on screen are checked for a type that has not been called out yet. */
const SCAN_MS = 250;

export function create(ctx, { document: doc = globalThis.document, now = () => performance.now(), rand = Math.random } = {}) {
  const queue = new RadioQueue({ rand });
  /** `NAME · KIT` of an allied soldier. */
  const callsign = id => {
    const row = (ctx.players ?? []).find?.(p => String(p?.id) === String(id));
    const kit = row ? decodeConquestPlayer(row)?.kit : null;
    return row?.name ? `${String(row.name)}${kit ? ` · ${kit}` : ''}`.toUpperCase() : 'ALLY';
  };
  const triggers = new RadioTriggers(queue, { now, ally: { selfId: () => ctx.selfId, callsign } });
  const card = new RadioCard(doc);
  const pings = new SquadPings(doc);
  let scanAt = 0;
  return {
    queue,
    triggers,
    update(dt, frame) {
      const t = now();
      if (t >= scanAt) {
        scanAt = t + SCAN_MS;
        const units = ctx.units?.units;
        if (units?.size) triggers.onUnits(units.values(), { camera: frame?.camera, self: frame?.self });
      }
      const callout = ctx.voice?.update(t, !!queue.current) ?? null;
      if (ctx.voice) queue.drop(entry => ctx.voice.covers(entry.key, t));
      const line = queue.update(t, !!callout);
      card.render(callout ?? line, t, frame);
      pings.update(ctx, frame);
    },
    onEvent(entry) {
      // An engineer's hands on a wall.
      if (entry[0] === 'weld') ctx.fx?.sparks?.(entry[1], entry[2], entry[3], 7, { color: 0xffc46a, speed: 3.5, size: 0.7, life: 0.35 });
      triggers.onFx(entry);
    },
    onState(state) {
      triggers.onState(state, ctx.serverTime?.() ?? null);
    },
    dispose() {
      card.dispose();
      pings.dispose();
      queue.reset();
    },
  };
}
