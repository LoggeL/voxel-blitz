// Extra 'bertha', client side: GRAND BERTHA, the railway gun behind the lines. Its state is ctx.state?.x?.bertha, layouts
// atop server/modes/conquest/invasion/extras/bertha/index.js.
//   gun.js      the gun on her viaduct        gauge.js    the charge above the hotbar
//   control.js  the fire control              marks.js    mark on the ground, halos of turned machines
//   shot.js     muzzle flash, flight, impact, dust on the lens
import { BERTHA, SHELLS } from '../../../../../shared/invasion/extras/bertha.js';
import { isTypingTarget } from '../../../keybindings.js';
import { loadPref, savePref } from '../../../ui/hud-support.js';
import { createControl } from './control.js';
import { createGauge } from './gauge.js';
import { createGun } from './gun.js';
import { createMarks } from './marks.js';
import { createShot } from './shot.js';

const KEY = 'KeyI', KEY_LABEL = 'I', PAD_LABEL = 'BACK + UP';
/** Set once this player has looked through the glass: from then on nobody has to be told what she is. */
const KNOWN_PREF = 'vb-invasion-bertha';
const REFUSALS = { charge: 'NOT LOADED YET', wave: 'ONE SHELL PER WAVE', busy: 'SHELL IS OUT', taken: 'GLASS IS TAKEN', dead: 'NOT NOW', phase: 'NOT NOW', shell: 'NOT IN STOCK' };

export function create(ctx) {
  if (typeof document === 'undefined' || typeof window === 'undefined' || !ctx.root || !ctx.input || !document.head?.appendChild || !document.body?.append) return {};
  const input = ctx.input, touch = !!input.usesTouchControls?.();
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = '/styles/invasion-x-bertha.css';
  document.head.appendChild(link);

  const gun = createGun(ctx), marks = createMarks(ctx), shot = createShot(ctx, gun);
  let note = null, asked = -Infinity, clock = 0, padAt = -Infinity;
  // The engine's clock, carried on between snapshots: it follows a server that runs late, which wall time does not.
  let serverNow = 0, stamp = 0;
  let serial = 0, counted = 0, firedSerial = 0, hitSerial = 0, laidFor = 0, movedAt = -Infinity;
  let known = loadPref(KNOWN_PREF, '0') === '1', shown = 0;
  const tell = (name, value, seconds = 2.4, short = name) => { note = { name, value, short, until: clock + seconds }; };
  const refused = reason => (reason === 'charge' ? tell('RAILWAY GUN · EVERY WAVE YOU HOLD LOADS HER', '', 3.4, REFUSALS.charge) : tell(REFUSALS[reason] ?? 'NOT NOW', '', 1.8));
  const control = createControl(ctx, { touch, refused, onOptics: open => ctx.sound?.('berthaOptics', null, { args: [open], gain: 0.7, cat: 'alert' }), onShell: () => ctx.sound?.('berthaOptics', null, { args: [false], gain: 0.4, cat: 'alert' }) });
  const state = () => ctx.state?.x?.bertha ?? null;

  function open() {
    const s = state();
    if (!s || control.busy) return;
    if (s.s) refused('busy'); else if (s.w) refused('wave'); else if (s.c < 100) refused('charge');
    else if (s.a && String(s.a[0]) !== String(ctx.selfId)) refused('taken');
    else if (control.open()) { asked = clock; if (!known) { known = true; savePref(KNOWN_PREF, '1'); } }
  }
  const gauge = createGauge(open, touch);
  const warn = document.createElement('div');
  warn.className = 'xb-warn'; warn.hidden = true;
  document.body.append(warn);

  ctx.onKey(event => {
    if (event.code !== KEY || event.repeat || event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey || isTypingTarget(event.target)) return;
    if (ctx.app.session?.gameplayInputEnabled === false) return;
    open();
  });
  // Controller: D-pad up opens the build mode; with Back held it opens the fire control instead.
  const toggle = input.consumeBuildToggle, wrapped = Object.hasOwn(input, 'consumeBuildToggle'), padToggle = function (...args) {
    const got = toggle.apply(this, args);
    if (control.busy) return null;
    if (got === 'next' && this.padButtons?.held?.scoreboard) { padAt = clock; open(); return null; }
    return got;
  };
  if (toggle) input.consumeBuildToggle = padToggle;

  const nameOf = id => String(ctx.players?.find?.(p => String(p.id) === String(id))?.name ?? 'SOMEBODY').toUpperCase().slice(0, 14);

  function view(s, now) {
    const pad = clock - padAt < 20;
    if (s.s) {
      const flying = now >= s.s[5], left = Math.max(0, (flying ? s.s[6] : s.s[5]) - now) / 1000;
      return { charge: flying ? 100 * left / (BERTHA.flightMs / 1000) : 100, state: 'shot', name: flying ? 'IMPACT IN' : 'BERTHA FIRES IN', value: flying ? left.toFixed(1) : String(Math.max(1, Math.ceil(left))) };
    }
    if (note && clock < note.until) return { charge: s.c, state: s.c >= 100 && !s.w ? 'ready' : 'charge', name: note.name, value: note.value, short: note.short };
    note = null;
    if (s.a) return { charge: 100, state: 'busy', name: 'AT THE GLASS', value: nameOf(s.a[0]) };
    if (s.w) return { charge: 100, state: 'wait', name: 'GRAND BERTHA', value: 'NEXT WAVE' };
    if (s.c >= 100) return { charge: 100, state: 'ready', name: 'GRAND BERTHA', value: 'READY', key: pad ? PAD_LABEL : KEY_LABEL };
    return { charge: s.c, state: 'charge', name: known ? 'GRAND BERTHA' : 'GRAND BERTHA · RAILWAY GUN, LOADING', value: `${s.c}%`, short: `${s.c}%` };
  }

  /** The order, the count, the shot and the flight all follow from one state row and the server's clock. */
  function follow(row, now) {
    const [n, , x, y, z, firedAt, hitAt] = row;
    if (n !== serial) {
      serial = n; counted = 99;
      if (now < firedAt) ctx.sound?.('berthaLay', [gun.x ?? x, BERTHA.track.y, BERTHA.track.z], { args: [Math.min(3, (firedAt - now) / 1000)], gain: 1.1, ref: 60, max: 500, cat: 'structure', priority: 2 });
    }
    if (now < firedAt) {
      const left = Math.ceil((firedAt - now) / 1000);
      if (left < counted) { counted = left; ctx.sound?.('berthaCount', null, { args: [left], gain: 0.55, cat: 'alert', priority: 3 }); }
    } else if (firedSerial !== n && hitSerial !== n && now < hitAt) { firedSerial = n; shot.fire([x, y, z], hitAt - now, row[1]); }
  }

  return {
    warm(group) { shot.warm(group); },
    update(dt) {
      const step = Math.min(0.25, Math.max(0, dt || 0));
      clock += step; serverNow += step * 1000;
      const s = state(), now = serverNow, row = s?.s ?? null;
      if (row) follow(row, now);
      if (s && s.c >= 100 && input.padButtons?.held?.scoreboard) padAt = clock;
      const target = control.mark ?? (row ? { x: row[2], z: row[4], shell: row[1] } : s?.a ? { x: s.a[2], z: s.a[3], shell: s.a[1] } : null);
      gun.lay(row ? [row[2], row[3], row[4]] : target ? [target.x, 40, target.z] : null);
      gun.update(step, ctx.state?.front ?? 1, (x, y, z) => ctx.fx?.emit('smokeColumn', [x, y, z], { count: 2, scale: 0.9, life: 0.7 }));
      if (gun.moving && clock - movedAt > 2.7) { movedAt = clock; ctx.sound?.('berthaMove', [gun.x, BERTHA.track.y, BERTHA.track.z], { gain: 1, ref: 45, max: 420, cat: 'structure', priority: 1 }); }
      marks.update(step, target && { ...target, strength: row ? 1 : control.mark ? 0.8 : 0.42, progress: row ? 1 - Math.max(0, row[6] - now) / (BERTHA.countMs + BERTHA.flightMs) : 0 });
      shot.update(step, row ? 1 - (row[6] - now) / BERTHA.flightMs : null);
      control.update(step, now);
      // Under the shell without knowing it is no way to go.
      const me = ctx.self?.state === 'alive' ? ctx.player?.pos : null;
      const under = !!row && !!me && !control.busy && Math.hypot(me.x - row[2], me.z - row[4]) < (SHELLS[row[1]]?.radius ?? 30);
      if (warn.hidden === under) warn.hidden = !under;
      if (under) { const text = `BERTHA IS AIMED HERE · ${Math.max(0, (row[6] - now) / 1000).toFixed(1)}`; if (warn.textContent !== text) warn.textContent = text; }
      if (!s || ctx.app.killcam?.active || ['victory', 'defeat'].includes(ctx.state?.phase) || ctx.match?.phase === 'post') gauge.hide(); else gauge.render(view(s, now), performance.now());
    },
    onEvent(entry) {
      switch (entry[0]) {
        case 'x_bertha_ready':
          if (!known && shown++ < 2) ctx.announce?.({ key: 'bertha:ready', tone: 'own', title: 'GRAND BERTHA IS LOADED', detail: `YOUR RAILWAY GUN · ONE SHELL A WAVE · ${touch ? 'TAP HER BAR' : `PRESS ${clock - padAt < 20 ? PAD_LABEL : KEY_LABEL}`} TO AIM`, ms: 5200, priority: 3 });
          ctx.sound?.('berthaReady', [gun.x ?? 0, BERTHA.track.y, BERTHA.track.z], { gain: 1.2, ref: 110, max: 900, cat: 'alert', priority: 3 }); break;
        case 'x_bertha_shell': tell('NEW SHELL', SHELLS[entry[1]]?.name ?? '', 6); break;
        case 'x_bertha_hit': {
          const [, n, shell, x, y, z, ax, az, lo, hi] = entry;
          hitSerial = n;
          shot.hit(shell, x, y, z, { x: ax, z: az }, Math.abs(lo), Math.abs(hi));
          control.landed();
          break;
        }
        case 'x_bertha_flung': shot.tumble?.(entry[1]); break;
        case 'x_bertha_turn': marks.turn(entry[2], entry[1]); break;
        case 'x_bertha_toll': tell(entry[1] ? `${entry[1]} MACHINE${entry[1] === 1 ? '' : 'S'}` : 'NO MACHINES', entry[2] ? `${entry[2]} PART${entry[2] === 1 ? '' : 'S'}` : '', 5); break;
        case 'refused': if (entry[2] === 'x' && String(entry[1]) === String(ctx.selfId) && (control.busy || clock - asked < 1.5)) control.refused(entry[3]); break;
        default: break;
      }
    },
    onState(match) {
      const next = Number(ctx.snapshot?.serverNow);
      if (Number.isFinite(next) && next !== stamp) {
        stamp = next;
        const gap = next - serverNow;
        serverNow += Math.abs(gap) > 300 ? gap : gap * 0.15;
      }
      if (match) return;
      marks.clear(); shot.clear(); control.close(true); gauge.hide();
    },
    dispose() {
      control.dispose(); gauge.dispose(); shot.dispose(); marks.dispose(); gun.dispose();
      if (input.consumeBuildToggle === padToggle) { if (wrapped) input.consumeBuildToggle = toggle; else delete input.consumeBuildToggle; }
      warn.remove(); link.remove();
    },
  };
}
