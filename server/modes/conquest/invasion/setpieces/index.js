// Set pieces: what a defence line does to the Choir in the moment the Choir takes it.
//
// TO ADD ONE: put a file next to this one, e.g. setpieces/kalkbruch.js, with
//
//   export default { line: 2, fire(ctx) { ... } };     // or named exports `line` and `fire`
//
// Nothing to register: every *.js in this folder except index.js and _*.js is loaded at server start
// (a file that does not import is logged and skipped). fire() runs ONCE per match, in the tick in
// which that line falls (Lines._fallBack, so also on the debug `lose`; not on a debug `line:n` jump,
// and not again when the line is retaken and lost a second time). A piece that also exports
// `capture: 0.5` fires earlier, in the tick in which its line is the front and that far captured.
// fire() must return at once: telegraph with ctx.banner() and do the work in ctx.after() / ctx.every(). ctx:
//
//   policy, engine, units (UnitSystem: list(), units.api), api (units.api: groundY, solid, ...)
//   line, next        the line that fell and the new front (null: that was the last one); .n, .name, .def
//   now               server ms (getter)
//   random()          seeded per match and line
//   fx(kind, ...v)    queue one inv_fx row, e.g. fx('boom', x, y, z, radius, style)
//   banner({ key, title, detail, tone: 'own'|'warn'|'danger'|'enemy', ms, x, z, stripes, priority })
//                     HUD banner for everybody (inv_fx row 'banner'); x/z add the arrow and distance
//   after(seconds, fn)  run fn() once, after that many seconds of live match time
//   every(fn)           run fn(dt, t) every live tick (t: seconds since registration) until it returns false
//   soldiers()        living soldiers, humans and allied bots (they must never be hurt by a set piece)
//
// ctx has the shape support/blast.js wants: blast(ctx, null, x, y, z, {...}) hurts only Choir units,
// digs a capped crater that spares defender structures and sends the boom fx; hurtUnit(ctx, u, ...) too.
// Timers and every() stop with the match and are dropped on reset. A throw is logged and drops that task.
import { readdirSync } from 'node:fs';
import { mulberry32 } from '../../../../../shared/noise.js';

export const SET_PIECES = [];
const dir = new URL('./', import.meta.url);
for (const name of readdirSync(dir).sort()) {
  if (!name.endsWith('.js') || name === 'index.js' || name.startsWith('_')) continue;
  try {
    const mod = await import(new URL(name, dir));
    const piece = mod.default ?? mod;
    if (Number.isInteger(piece?.line) && typeof piece.fire === 'function') SET_PIECES.push(piece);
  } catch (error) {
    console.error(`[invasion] set piece ${name} did not load`, error);
  }
}

export function createSetPieces(policy, pieces = SET_PIECES) {
  const engine = policy.engine;
  let fired = new Set(), tasks = [], clock = 0, seed = 0;

  const guard = (what, fn) => {
    try { return fn(); } catch (error) {
      console.error(`[invasion] set piece ${what} failed`, error);
      return false;
    }
  };

  function context(line, next) {
    const ctx = {
      policy, engine, units: policy.units, api: policy.units.api, line, next,
      get now() { return engine.now; },
      random: mulberry32((seed ^ Math.imul(line.n, 2654435761)) >>> 0),
      fx: (kind, ...values) => { policy.fx.push([kind, ...values]); },
      banner: ({ key, title, detail = '', tone = 'warn', ms = 3200, x = null, z = null, stripes = false, priority = 7 }) => {
        policy.fx.push(['banner', String(key ?? `setpiece:${line.n}`), String(title), String(detail), tone, ms, x, z, stripes ? 1 : 0, priority]);
      },
      after: (seconds, fn) => {
        const due = clock + Math.max(0, seconds);
        tasks.push({ line: line.n, run: () => { if (clock + 1e-9 < due) return true; fn(); return false; } });
      },
      every: fn => {
        const from = clock;
        tasks.push({ line: line.n, run: dt => fn(dt, clock - from) !== false });
      },
      soldiers: () => [...engine.entities.values()].filter(p => p.state === 'alive' && !p.unitBody && !p.npcRole),
    };
    return ctx;
  }

  return {
    get busy() { return tasks.length; },
    reset() {
      fired = new Set(); tasks = []; clock = 0;
      seed = (policy.matchSeed ?? Math.floor(Math.random() * 0x7fffffff)) >>> 0;
    },
    /** From InvasionPolicy.onLineLost. */
    onLineLost(line, next = null) {
      if (policy.phase !== 'live' || fired.has(line.n)) return;
      fired.add(line.n);
      for (const piece of pieces) {
        if (piece.line !== line.n) continue;
        guard(`line ${line.n}`, () => piece.fire(context(line, next)));
      }
    },
    /** From InvasionPolicy._tickLive; dt in seconds. */
    tick(dt) {
      clock += dt;
      // A piece with `capture` does not wait for the loss: it fires once its line is the front and this far taken (keep.js).
      const front = policy.lines?.frontLine?.();
      if (front && front.state !== 'lost' && !fired.has(front.n)
        && pieces.some(p => p.line === front.n && p.capture > 0 && front.capture >= p.capture)) this.onLineLost(front);
      if (!tasks.length) return;
      // Tasks added while these run start with the next tick.
      const running = tasks;
      tasks = [];
      const kept = running.filter(task => guard(`line ${task.line} task`, () => task.run(dt)) === true);
      tasks = kept.concat(tasks);
    },
  };
}
