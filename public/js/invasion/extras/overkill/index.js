// Extra 'overkill', the style meter: card, sounds, banners and ALL STOPS OUT on the soldiers.
// Numbers and names: shared/invasion/extras/overkill.js. Server: server/modes/conquest/invasion/extras/overkill/.
import { OVERKILL, TRICKS, trickLabel } from '../../../../../shared/invasion/extras/overkill.js';
import { createMeter } from './meter.js';
import { createStops } from './stops.js';

const PIPE_MS = 85;

export function create(ctx) {
  const doc = globalThis.document;
  if (!doc?.createElement || !doc.head || !doc.body) return {};
  const link = doc.createElement('link');
  link.rel = 'stylesheet';
  link.href = '/styles/invasion-x-overkill.css';
  doc.head.appendChild(link);
  const meter = createMeter(), stops = createStops(ctx);
  const hudRoot = doc.getElementById('hud');
  const data = { rank: 0, bar: 0, chain: 0, state: '' };
  /** Ids of the soldiers with all stops out, and what the last snapshot said about the own meter. */
  let until = new Map(), tuttiUntil = 0, own = null, rank = 0, playing = false, step = 0, pipeAt = 0, clock = 0;

  const self = () => String(ctx.selfId ?? '');
  const nameOf = id => ctx.players?.find(p => String(p.id) === String(id))?.name ?? 'SOMEBODY';
  const has = id => tuttiUntil > clock || (until.get(String(id)) ?? 0) > clock;
  const sound = (name, args, gain, pos = null, more) => ctx.sound?.(name, pos, { args, gain, priority: 0.7, cat: 'alert', ...more });

  function hidden() {
    const app = ctx.app;
    if (!ctx.state || ctx.match?.phase === 'post' || ctx.hud?.settingsOpen || hudRoot?.classList.contains('hidden')) return true;
    return !!(app.conquestHud?.deploy?.open || app.conquestHud?.bigMap?.open || app.killcam?.active);
  }
  /** The prediction reloads as fast as the authority does (server: player.reloadRate). */
  function hands(fast) {
    const weapon = ctx.app?.weapon, rate = fast ? OVERKILL.stops.reload : 1;
    if (weapon && weapon.reloadRate !== rate) weapon.reloadRate = rate;
  }

  return {
    onState(state) {
      const x = state?.x?.overkill, me = self();
      until.clear();
      tuttiUntil = x?.t ?? 0;
      own = null;
      for (const row of x?.r ?? []) {
        if (row[4]) until.set(String(row[0]), row[4]);
        if (String(row[0]) === me) own = row;
      }
      const now = own?.[1] ?? 0;
      if (own && !hidden()) {
        if (now > rank) sound('overkillRank', [now], 0.5);
        else if (now < rank && !playing) sound('overkillDrop', [], 0.4);
      }
      rank = now;
    },

    update(dt, frame) {
      clock = frame.serverTime ?? ctx.snapshot?.serverNow ?? 0;
      const mine = until.get(self()) ?? 0, mineOn = mine > clock, all = tuttiUntil > clock, visible = !hidden();
      if (playing && !(mineOn || all) && visible) sound('overkillStopsEnd', [], 0.4);
      playing = mineOn || all;
      hands(playing);
      let view = null;
      if (own || playing) {
        view = data;
        data.rank = own?.[1] ?? 0;
        data.chain = own?.[3] ?? 0;
        data.state = all ? 'tutti' : mineOn ? 'stops' : '';
        // While it plays the bar shows the time that is left of it.
        data.bar = all ? (tuttiUntil - clock) / OVERKILL.tutti.ms * 100 : mineOn ? (mine - clock) / OVERKILL.stops.ms * 100 : own[2];
      }
      meter.draw(view, frame.now, visible);
      stops.update(Math.min(0.1, Math.max(0, dt || 0)), ctx.players, until.size || all ? has : null, self());
    },

    onEvent(entry) {
      const [kind, a, b, c, d, e] = entry;
      if (kind === 'x_overkill_trick') {
        if (String(a) !== self() || !TRICKS[b]) return;
        meter.trick(b, c, d, e, performance.now());
        sound('overkillTrick', [Math.min(5, Math.floor(TRICKS[b].points / 28))], 0.5);
      } else if (kind === 'x_overkill_stops') {
        const mine = String(a) === self();
        sound('overkillStops', [], mine ? 0.55 : 0.3);
        if (mine) ctx.fx?.shake(0.25);
        else ctx.announce?.({ key: 'overkill:stops', tone: 'own', title: 'ALL STOPS OUT', detail: nameOf(a), ms: 2200, priority: 1 });
      } else if (kind === 'x_overkill_tutti') {
        sound('overkillTutti', [], 0.6);
        ctx.fx?.shake(0.35);
        ctx.announce?.({ key: 'overkill:tutti', tone: 'own', title: 'TUTTI', detail: c > 0 ? `THE WHOLE LINE PLAYS · +${Math.round(c)} SUPPLY` : 'THE WHOLE LINE PLAYS', ms: 3200, priority: 3 });
      } else if (kind === 'x_overkill_wave' && TRICKS[b]) {
        sound('overkillWave', [], 0.4);
        ctx.announce?.({ key: 'overkill:wave', tone: 'own', title: trickLabel(b, c), detail: `TRICK OF THE WAVE · ${nameOf(d)}`, ms: 3400, priority: 2 });
      }
    },

    onGameEvent(event) {
      if (event?.kind !== 'shoot' || event.vehicleId || !Array.isArray(event.o) || !Array.isArray(event.d) || !has(event.id)) return;
      const mine = String(event.id) === self(), now = performance.now();
      if (mine) {
        // Embers beside the own muzzle; the middle of the view stays clear.
        const [x, y, z] = event.o, [dx, dy, dz] = event.d;
        meter.beat();
        ctx.fx?.sparks(x + dx * 1.4 - dz * 0.25, y + dy * 1.4 - 0.25, z + dz * 1.4 + dx * 0.25, 3, { color: 0xffa23a, speed: 4, size: 0.6, life: 0.3 });
      } else stops.jet(event.id, event.o, event.d);
      if (now - pipeAt < PIPE_MS) return;
      pipeAt = now;
      sound('overkillPipe', [step++], mine ? 0.4 : 0.35, mine ? null : event.o, { cat: 'weapon', max: 70 });
    },

    dispose() {
      hands(false);
      meter.dispose();
      stops.dispose();
      link.remove();
      until = new Map();
    },
  };
}
