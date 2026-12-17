/**
 * Commander radio: LONGWATCH ACTUAL comments on the match in short subtitles.
 *   lines.js     the script (variants, tone, priority per line id)
 *   queue.js     priority queue and rate limiting
 *   triggers.js  match state, inv_fx and first sightings -> lines
 *   card.js      the card on the left above the minimap
 * The hook contract is documented at the top of ../index.js. `options` exists for tools/invasion/radio-test.mjs.
 */
import { RadioQueue } from './queue.js';
import { RadioTriggers } from './triggers.js';
import { RadioCard } from './card.js';

/** How often the units on screen are checked for a type that has not been called out yet. */
const SCAN_MS = 250;

export function create(ctx, { document: doc = globalThis.document, now = () => performance.now(), rand = Math.random } = {}) {
  const queue = new RadioQueue({ rand });
  const triggers = new RadioTriggers(queue, { now });
  const card = new RadioCard(doc);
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
      card.render(queue.update(t), t);
    },
    onEvent(entry) {
      triggers.onFx(entry);
    },
    onState(state) {
      triggers.onState(state, ctx.serverTime?.() ?? null);
    },
    dispose() {
      card.dispose();
      queue.reset();
    },
  };
}
