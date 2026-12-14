/**
 * Valkyrie Viaduct collapse on the HUD (Ironfjord, flag C). Reads only the
 * decoded `ev` row (phase, gauge, time left, extra [chargeMask]) and server
 * `map_event` events; nothing is predicted.
 *
 *   damaged  amber outline over the span, "VIADUCT · n %" marker,
 *            "VALKYRIE VIADUCT · DAMAGED · SUPPORTS AT n %" banner
 *   charges  pulsing amber hazard stripes over the span, pulsing charge pips
 *            on each planted pier for both teams, fuse countdown banner
 *   failing  pulsing hazard stripes, "VIADUCT · COLLAPSING" marker, countdown
 *   down     glacial fjord water gap and jagged white break marks on the maps,
 *            "VIADUCT · DOWN" marker, "NORTH LANE CUT" banner
 */
import { LEVOLUTION_STAGE } from '../../../../../shared/map-events/levolution.js';
import { VIADUCT_TUNING, viaductMapState } from '../../../../../shared/map-events/viaduct.js';
import { paintBridge } from '../bridge-hud.js';
import { levolutionPresenter, levolutionSupports } from './levolution.js';

const BASE = levolutionPresenter({ water: true });
const HAZARD = '#ffb020';
const INK = '#14100a';

function paintChargeStripes(ctx, box, px, nowMs) {
  const x0 = box.x0, x1 = box.x1 + 1, z0 = box.z0, z1 = box.z1 + 1;
  const w = x1 - x0, h = z1 - z0;
  const pulse = 0.45 + 0.35 * Math.abs(Math.sin(nowMs / 180));
  const line = m => Math.max(m / Math.max(px, 1e-3), 0.25);
  ctx.save();
  ctx.globalAlpha = pulse;
  ctx.beginPath(); ctx.rect(x0, z0, w, h); ctx.clip();
  ctx.fillStyle = INK; ctx.fillRect(x0, z0, w, h);
  ctx.strokeStyle = HAZARD; ctx.lineWidth = Math.max(1, Math.min(w, h) / 5);
  ctx.beginPath();
  for (let d = -h; d < w + h; d += Math.max(2, Math.min(w, h) / 2.5)) {
    ctx.moveTo(x0 + d, z0); ctx.lineTo(x0 + d - h, z0 + h);
  }
  ctx.stroke();
  ctx.restore();
  ctx.save();
  ctx.strokeStyle = HAZARD; ctx.lineWidth = line(2);
  ctx.strokeRect(x0, z0, w, h);
  ctx.restore();
}

export const VIADUCT_PRESENTER = Object.freeze({
  banner(ev, ctx, base) {
    if (ev?.note || ev?.phase === 'done') return null;
    if (!base) return undefined;
    if (ev.phase === 'armed' && ev.reason === 'damaged' && Number.isFinite(ev.data?.integrity)) {
      return { ...base, detail: `SUPPORTS AT ${Math.round(ev.data.integrity)} %` };
    }
    return undefined;
  },

  paintMap(ctx, event, { nowMs = 0, px = 1 } = {}) {
    const s = viaductMapState(event);
    if (!ctx || !s) return;
    if (s.armed) {
      for (const box of event?.def?.tuning?.levolution?.structure.span ?? []) {
        paintChargeStripes(ctx, box, px, nowMs);
      }
      return;
    }
    BASE.paintMap(ctx, event, { nowMs, px });
  },

  mapItems(event, _cq, selfTeam) {
    const s = viaductMapState(event);
    if (!s || s.phase === 'idle') return [];
    const a = event.anchor;
    const tone = s.down ? 'danger' : 'hazard';
    const items = a ? [{
      kind: 'event', id: event.id, x: a.x, z: a.z, glyph: event.def.glyph ?? 'collapse', label: event.def.short,
      phase: s.phase, tone, progress: event.progress, pulse: s.failing ? 1 : 0, faded: s.phase === 'done',
    }] : [];
    if (s.armed) {
      VIADUCT_TUNING.charges.forEach((c, i) => {
        if (!s.charges[i]) return;
        items.push({
          kind: 'event-point', id: `viaduct:charge:${c.id}`, x: c.x, z: c.z, glyph: 'charge', progress: 0,
          rel: event.team && selfTeam ? (event.team === selfTeam ? 'own' : 'enemy') : null,
        });
      });
    }
    return items;
  },

  marker(model, event) {
    const s = viaductMapState(event);
    if (!s) return BASE.marker(model, event);
    if (s.stage >= LEVOLUTION_STAGE.down) return { ...model, name: `${event.def.short} · DOWN` };
    if (s.stage === LEVOLUTION_STAGE.failing) return { ...model, name: `${event.def.short} · COLLAPSING` };
    if (s.armed) {
      const sec = Number.isFinite(event.leftMs) ? Math.ceil(event.leftMs / 1000) : null;
      return { ...model, name: sec != null ? `${event.def.short} · ${sec} S` : `${event.def.short} · CHARGES` };
    }
    if (s.damaged) return { ...model, name: `${event.def.short} · ${levolutionSupports(event)} %` };
    return model;
  },
});

export { paintBridge };
