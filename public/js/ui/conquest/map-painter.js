/**
 * Canvas painting shared by the minimap, the full map and the deploy map.
 * Inputs are mapItems() from conquest-hud-state.js (authoritative positions
 * only) plus the map statics; the painter never decides what is visible.
 */
import { CQ_COLORS } from '../conquest-hud-state.js';
import { drawIcon } from './icons.js';
import { paintMapEventUnit } from './map-events.js';

/** Top-down overview render per battlefield (tools/render-map-scenes.mjs overview shots). */
export const OVERVIEW_URLS = Object.freeze({
  frontier: './assets/maps/frontier-overview.png',
  redrock: './assets/maps/redrock-overview.png',
  fjord: './assets/maps/fjord-overview.png',
  longwatch: './assets/maps/longwatch-overview.png',
});
export const OVERVIEW_URL = OVERVIEW_URLS.frontier;
let overviewUrl = OVERVIEW_URL;
/** Pick the overview the maps draw (ConquestHud.update passes mapMeta.id); unknown ids keep Frontier's. */
export function setOverviewMap(mapId) {
  overviewUrl = OVERVIEW_URLS[mapId] ?? OVERVIEW_URL;
  return overviewUrl;
}
const TONE = Object.freeze({ own: CQ_COLORS.own, enemy: CQ_COLORS.enemy, neutral: CQ_COLORS.neutral,
  squad: CQ_COLORS.squad, spotted: CQ_COLORS.spotted, self: CQ_COLORS.self, contested: CQ_COLORS.contested });
export const toneColor = rel => TONE[rel] ?? TONE.neutral;
/** Supply crate glyph colours: the ammo crate's stencil yellow, the medical crate's red cross. */
export const CRATE_TONE = Object.freeze({ ammocrate: '#ffd166', medcrate: '#ff6b6b' });
/** Request glyphs (comms-state.js REQUEST_ICONS; repeated so the shared painter keeps its imports light). */
const REQUEST_GLYPHS = Object.freeze({ medic: 'revive', ammo: 'ammo', repair: 'repair', ride: 'jeep' });

let overview = null;
/** One shared overview image (top-down render of the whole map square). */
export function overviewImage(url = overviewUrl) {
  if (typeof Image !== 'function') return null;
  if (!overview || overview.dataset?.src !== url) {
    overview = new Image();
    overview.decoding = 'async';
    overview.src = url;
    if (overview.dataset) overview.dataset.src = url;
  }
  return overview;
}
export const imageReady = image => !!image && image.complete && image.naturalWidth > 0;

/** Terrain fallback: flat ground, the combat area and road polylines from mapMeta.conquest. */
export function paintVectorBase(ctx, meta, toCanvas, scale) {
  ctx.fillStyle = '#2c3a2c';
  ctx.fillRect(-1e4, -1e4, 2e4, 2e4);
  const area = meta?.combatArea;
  if (area) {
    const a = toCanvas(area.minX, area.minZ), b = toCanvas(area.maxX, area.maxZ);
    ctx.fillStyle = '#3c4b35';
    ctx.fillRect(Math.min(a.x, b.x), Math.min(a.y, b.y), Math.abs(b.x - a.x), Math.abs(b.y - a.y));
  }
  for (const road of Array.isArray(meta?.roads) ? meta.roads : []) {
    const points = Array.isArray(road.points) ? road.points : [];
    if (points.length < 2) continue;
    ctx.beginPath();
    points.forEach((p, i) => { const c = toCanvas(p[0], p.length >= 3 ? p[2] : p[1]); if (i) ctx.lineTo(c.x, c.y); else ctx.moveTo(c.x, c.y); });
    ctx.strokeStyle = road.kind === 'paved' ? '#8e8a7e' : '#7a6a4f';
    ctx.lineWidth = Math.max(1, (road.width || 6) * scale);
    ctx.stroke();
  }
  for (const crossing of Array.isArray(meta?.crossings) ? meta.crossings : []) {
    const c = toCanvas(crossing.x, crossing.z);
    ctx.fillStyle = crossing.kind === 'bridge' ? '#b8b1a0' : '#5d8fb0';
    ctx.fillRect(c.x - 3, c.y - 3, 6, 6);
  }
}

/** A Breakthrough front line between two canvas points (frontLineItems): red dashes for the side's own bound. */
export function paintFrontLine(ctx, item, a, b, scale = 1) {
  ctx.save();
  ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y);
  ctx.lineWidth = (item.tone === 'danger' ? 2.5 : 1.5) * scale;
  ctx.setLineDash(item.tone === 'danger' ? [7 * scale, 4 * scale] : [3 * scale, 5 * scale]);
  ctx.strokeStyle = item.tone === 'danger' ? '#ff5b4ce6' : '#ffffff66';
  ctx.stroke();
  ctx.restore();
}

const letters = new Map();
const LETTER_BOX = 3;

function writeLetter(ctx, label, color, size, x, y) {
  ctx.fillStyle = color;
  ctx.font = `800 ${size}px "Rajdhani", "Barlow Condensed", system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, x, y);
}

/**
 * The letter of a flag, centred on the origin (`at`: where that is on the canvas). Text on a canvas in the document
 * first flushes every pending style change, so each letter is written once onto one that is not, and copied from there.
 */
function paintLetter(ctx, label, color, size, at) {
  if (typeof OffscreenCanvas !== 'function' || String(label).length > 2 || globalThis.document?.fonts?.status === 'loading') {
    writeLetter(ctx, label, color, size, 0, 1);
    return;
  }
  const key = `${label}|${color}|${size}`;
  let sprite = letters.get(key);
  if (!sprite) {
    if (letters.size >= 64) letters.clear();
    const half = Math.ceil(size * LETTER_BOX / 2);
    sprite = new OffscreenCanvas(half * 2, half * 2);
    writeLetter(sprite.getContext('2d'), label, color, size, half, half + 1);
    letters.set(key, sprite);
  }
  // On whole pixels, or the copy would blur.
  ctx.drawImage(sprite, Math.round(at.x) - at.x - sprite.width / 2, Math.round(at.y) - at.y - sprite.height / 2);
}

/**
 * Flag zone ring with owner fill, progress arc toward the leaning side and the
 * letter. Breakthrough: a locked flag is drawn dim with a padlock, a captured
 * one faded.
 */
export function paintFlag(ctx, item, c, radiusPx, { letterSize = 12, pulse = 0 } = {}) {
  const color = toneColor(item.rel);
  ctx.save();
  if (item.role === 'locked' || item.role === 'captured') ctx.globalAlpha = item.role === 'locked' ? 0.5 : 0.62;
  ctx.beginPath();
  ctx.arc(c.x, c.y, Math.max(radiusPx, 4), 0, Math.PI * 2);
  ctx.fillStyle = `${color}33`;
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = item.contested ? TONE.contested : `${color}cc`;
  if (item.contested) ctx.setLineDash([3, 3]);
  ctx.stroke();
  ctx.setLineDash([]);
  if (item.fill > 0 && item.fill < 0.999) {
    ctx.beginPath();
    ctx.arc(c.x, c.y, Math.max(radiusPx, 4) + 2.5, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * item.fill);
    ctx.strokeStyle = toneColor(item.lean);
    ctx.lineWidth = 3;
    ctx.stroke();
  }
  if (item.order) {
    // The own squad's order: a pulsing double ring in squad green (design A).
    const base = Math.max(radiusPx, 4) + letterSize * 0.55;
    ctx.strokeStyle = CQ_COLORS.squad;
    ctx.globalAlpha = 0.95;
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(c.x, c.y, base + 3, 0, Math.PI * 2); ctx.stroke();
    ctx.globalAlpha = 0.35 + 0.3 * Math.min(1, pulse);
    ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.arc(c.x, c.y, base + 7 + pulse * 2, 0, Math.PI * 2); ctx.stroke();
    ctx.globalAlpha = 1;
  }
  const size = letterSize + 6;
  ctx.translate(c.x, c.y);
  ctx.rotate(Math.PI / 4);
  ctx.fillStyle = '#0d151bf0';
  ctx.fillRect(-size / 2, -size / 2, size, size);
  ctx.lineWidth = 2 + pulse;
  ctx.strokeStyle = item.contested ? TONE.contested : color;
  ctx.strokeRect(-size / 2, -size / 2, size, size);
  ctx.rotate(-Math.PI / 4);
  paintLetter(ctx, item.label, color, letterSize, c);
  if (item.role === 'locked') { ctx.globalAlpha = 0.9; drawIcon(ctx, 'padlock', size * 0.62, -size * 0.62, letterSize * 0.95, '#e8eef2'); }
  if (item.supply) {
    // Supply cache pip (shared/flag-cache.js): a small crate under the letter's right corner, amber
    // while it pays the own side, grey while an enemy stands in the zone.
    const pip = Math.max(4, letterSize * 0.48), px = size * 0.5, py = size * 0.42;
    ctx.globalAlpha = 1;
    ctx.fillStyle = '#0d151bf0';
    ctx.fillRect(px - pip / 2 - 1.5, py - pip / 2 - 1.5, pip + 3, pip + 3);
    ctx.fillStyle = item.supply === 'on' ? '#ffd36a' : '#7d8a93';
    ctx.fillRect(px - pip / 2, py - pip / 2, pip, pip);
    ctx.fillStyle = '#0d151bcc';
    ctx.fillRect(px - pip / 2, py - 0.5, pip, 1);
  }
  ctx.restore();
}

/** Units: self arrow, squad (green) and team (blue) dots, downed crosses, spotted red diamonds, hull glyphs, map event badges. */
export function paintUnit(ctx, item, c, heading = 0, size = 1) {
  ctx.save();
  ctx.translate(c.x, c.y);
  switch (item.kind) {
    case 'self':
      ctx.rotate(-heading);
      ctx.beginPath(); ctx.moveTo(0, -8 * size); ctx.lineTo(5.5 * size, 6 * size); ctx.lineTo(0, 3 * size); ctx.lineTo(-5.5 * size, 6 * size); ctx.closePath();
      ctx.fillStyle = TONE.self; ctx.strokeStyle = '#0b1218'; ctx.lineWidth = 2; ctx.stroke(); ctx.fill();
      break;
    case 'squad':
    case 'team': {
      const r = (item.kind === 'squad' ? 4 : 3) * size;
      ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.fillStyle = toneColor(item.rel); ctx.strokeStyle = '#0b1218'; ctx.lineWidth = 1.5; ctx.stroke(); ctx.fill();
      break;
    }
    case 'down':
      ctx.fillStyle = CQ_COLORS.down;
      ctx.fillRect(-1.5 * size, -5 * size, 3 * size, 10 * size); ctx.fillRect(-5 * size, -1.5 * size, 10 * size, 3 * size);
      break;
    case 'spotted':
      ctx.rotate(Math.PI / 4);
      ctx.fillStyle = TONE.spotted; ctx.strokeStyle = '#1a0606'; ctx.lineWidth = 1.5;
      ctx.fillRect(-4 * size, -4 * size, 8 * size, 8 * size); ctx.strokeRect(-4 * size, -4 * size, 8 * size, 8 * size);
      break;
    case 'vehicle': {
      const color = toneColor(item.rel);
      ctx.beginPath(); ctx.arc(0, 0, 8 * size, 0, Math.PI * 2); ctx.fillStyle = '#0b1218d9'; ctx.fill();
      ctx.lineWidth = 1.5; ctx.strokeStyle = color; ctx.stroke();
      drawIcon(ctx, item.vehicleType || 'tank', 0, 0, 13 * size, color);
      break;
    }
    case 'request': {
      // A live comm rose request (NEED MEDIC / AMMO / REPAIR / RIDE): a dark disc with the glyph.
      const color = item.rel === 'self' ? TONE.self : TONE.squad;
      ctx.beginPath(); ctx.arc(0, 0, 7.5 * size, 0, Math.PI * 2); ctx.fillStyle = '#0b1218e6'; ctx.fill();
      ctx.lineWidth = 1.5; ctx.strokeStyle = color; ctx.stroke();
      drawIcon(ctx, REQUEST_GLYPHS[item.comm] || 'revive', 0, 0, 10 * size, color);
      break;
    }
    case 'beacon': {
      // Recon SPAWN BEACON: the antenna glyph in a dark disc, ringed in its tone (a dimmed ring while cooling down).
      const color = toneColor(item.rel);
      ctx.beginPath(); ctx.arc(0, 0, 7.5 * size, 0, Math.PI * 2); ctx.fillStyle = '#0b1218e6'; ctx.fill();
      ctx.lineWidth = 1.5 * size; ctx.strokeStyle = item.cooldownMs > 0 ? `${color}66` : color; ctx.stroke();
      drawIcon(ctx, 'beacon', 0, 0, 12 * size, color);
      break;
    }
    case 'crate': {
      // An own supply crate: the ammo box or the medical cross in a dark square (yours ringed in the self tone).
      const color = item.crate === 'medcrate' ? CRATE_TONE.medcrate : CRATE_TONE.ammocrate;
      ctx.fillStyle = '#0b1218e6'; ctx.fillRect(-6 * size, -6 * size, 12 * size, 12 * size);
      ctx.strokeStyle = toneColor(item.rel); ctx.lineWidth = 1.2 * size; ctx.strokeRect(-6 * size, -6 * size, 12 * size, 12 * size);
      drawIcon(ctx, item.glyph || 'ammo', 0, 0, 10 * size, color);
      break;
    }
    case 'sensor':
      ctx.beginPath(); ctx.arc(0, 0, 3 * size, 0, Math.PI * 2);
      ctx.fillStyle = toneColor(item.rel); ctx.strokeStyle = '#0b1218'; ctx.lineWidth = 1.5; ctx.stroke(); ctx.fill();
      break;
    case 'sensed':
      // Revealed by a motion sensor: a red dot with a soft halo.
      ctx.beginPath(); ctx.arc(0, 0, 6 * size, 0, Math.PI * 2); ctx.fillStyle = `${TONE.spotted}40`; ctx.fill();
      ctx.beginPath(); ctx.arc(0, 0, 3.2 * size, 0, Math.PI * 2);
      ctx.fillStyle = TONE.spotted; ctx.strokeStyle = '#1a0606'; ctx.lineWidth = 1.2; ctx.stroke(); ctx.fill();
      break;
    case 'hq': {
      const color = toneColor(item.rel);
      ctx.fillStyle = '#0b1218e6'; ctx.fillRect(-9 * size, -9 * size, 18 * size, 18 * size);
      ctx.strokeStyle = color; ctx.lineWidth = 1.5; ctx.strokeRect(-9 * size, -9 * size, 18 * size, 18 * size);
      drawIcon(ctx, 'hq', 0, 0, 13 * size, color);
      break;
    }
    case 'event':
    case 'event-point':
      // Map events (map-events.js): the hexagon badge at the event, a disc per usable interaction point.
      paintMapEventUnit(ctx, item, size);
      break;
    default: break;
  }
  ctx.restore();
}

const ORDER = Object.freeze({ front: 0, hq: 0, flag: 1, event: 1.5, aura: 2, vehicle: 2, 'event-point': 2.5, beacon: 3, sensor: 3, team: 3, squad: 4, down: 5, request: 5, sensed: 6, spotted: 6, self: 7 });

/** A motion sensor's sensing reach: a faint dashed ring (minimap and full map). */
export function paintSensorRing(ctx, c, radiusPx, color, scale = 1) {
  ctx.save();
  ctx.beginPath(); ctx.arc(c.x, c.y, radiusPx, 0, Math.PI * 2);
  ctx.fillStyle = `${color}12`; ctx.fill();
  ctx.setLineDash([3 * scale, 3 * scale]); ctx.strokeStyle = `${color}b0`; ctx.lineWidth = 1.2 * scale; ctx.stroke();
  ctx.restore();
}
export const sortItems = items => [...items].sort((a, b) => (ORDER[a.kind] ?? 9) - (ORDER[b.kind] ?? 9));
