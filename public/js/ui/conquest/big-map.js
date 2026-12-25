/**
 * North-up full map (M) and the deploy map. Draws the whole battlefield with
 * flag zones, HQs, squad, team, spotted enemies, vehicles and optional deploy
 * spawn points (selectable by pointer).
 */
import { el } from '../hud-support.js';
import { promptLabel } from '../../keybindings.js';
import { CQ_COLORS } from '../conquest-hud-state.js';
import { drawIcon } from './icons.js';
import { imageReady, overviewImage, paintFlag, paintFrontLine, paintSensorRing, paintUnit, paintVectorBase, sortItems, toneColor } from './map-painter.js';
import { paintBridge, paintBridgeFlag } from './bridge-hud.js';
import { paintMapEvents } from './map-events.js';
import { paintContacts } from '../../invasion/hud/radar.js';

/** Flag name size on the north-up maps, in CSS px (scaled down from the max on small maps). */
const LABEL_MIN_PX = 8;
const LABEL_MAX_PX = 11;
/** Below this map size (phone landscape deploy) names only clutter the spawn markers; the spawn list names flags. */
const LABEL_MIN_MAP_PX = 220;

/** A pick on the full map lands on a flag within this share of the map width (its diamond and zone). */
const FLAG_PICK_RADIUS = 0.06;

export class NorthUpMap {
  constructor(parent, className = 'cq-northmap', { onPick = null, onFlag = null, onPoint = null, onHover = null } = {}) {
    this.root = el('div', className, parent);
    this.canvas = el('canvas', 'cq-northmap-canvas', this.root);
    this.context = this.canvas.getContext?.('2d') ?? null;
    this.image = overviewImage();
    this.spawnHits = [];
    this.flagHits = [];
    this.onFlag = onFlag;
    this._px = 0;
    this._extent = 768;
    // A map event tool (a call-in designator, map-events/<id>.js) may take a pick or follow the pointer first.
    if (onHover) {
      this.canvas.addEventListener('pointermove', event => {
        const rect = this.canvas.getBoundingClientRect?.();
        if (rect?.width) onHover(this.worldAt((event.clientX - rect.left) / rect.width, (event.clientY - rect.top) / rect.width));
      });
      // On touch, leave immediately follows the tap. Keep any refusal readable until the next tap.
      this.canvas.addEventListener('pointerleave', event => { if (event.pointerType !== 'touch') onHover(null); });
    }
    if (onPick || onFlag || onPoint) {
      this.canvas.addEventListener('pointerdown', event => {
        const rect = this.canvas.getBoundingClientRect?.();
        if (!rect || !rect.width) return;
        const x = (event.clientX - rect.left) / rect.width, y = (event.clientY - rect.top) / rect.width;
        if (onPoint?.(this.worldAt(x, y)) === true) { event.preventDefault?.(); return; }
        if (onPick) {
          let best = null, bestD = 0.045;
          for (const hit of this.spawnHits) {
            const d = Math.hypot(hit.u - x, hit.v - y);
            if (d < bestD) { bestD = d; best = hit; }
          }
          if (best) { event.preventDefault?.(); onPick(best.spawn); return; }
        }
        const flag = this.flagAt(x, y);
        if (flag && this.onFlag) { event.preventDefault?.(); this.onFlag(flag); }
      });
    }
  }

  /** World metres {x, z} of a map point (u, v in shares of the canvas width, as drawn last). */
  worldAt(u, v) { return { x: u * this._extent, z: v * this._extent }; }

  /** The flag id drawn nearest to a map point (u, v in 0..1 of the canvas), or null. */
  flagAt(u, v) {
    // Each flag takes picks within its own reach (its zone, at least FLAG_PICK_RADIUS); of two in reach the nearer wins.
    let best = null, bestD = Infinity;
    for (const hit of this.flagHits) {
      const d = Math.hypot(hit.u - u, hit.v - v);
      if (d < Math.max(FLAG_PICK_RADIUS, hit.r) && d < bestD) { bestD = d; best = hit.id; }
    }
    return best;
  }

  /** `ratio` = height by width: 1 is the square, less a strip as flat as the world. */
  _resize(ratio = 1) {
    const css = Math.max(120, ratio < 1 ? this.root.clientWidth || 560 : Math.min(this.root.clientWidth || 560, this.root.clientHeight || 560));
    const dpr = Math.min(2, globalThis.devicePixelRatio || 1);
    const px = Math.round(css * dpr), py = Math.round(px * ratio);
    if (px !== this._px || py !== this._py) { this._px = px; this._py = py; this.canvas.width = px; this.canvas.height = py; }
    return { css, px, py };
  }

  /** Map square → canvas: the full world, with a little margin. `strip` leaves out the empty rest below a flat world. */
  draw({ items = [], size = { x: 768, z: 768 }, meta = null, spawns = null, selected = null, nowMs = 0, labels = true, bridge = null, mapEvents = null,
    overlay = null, contacts = null, strip = false } = {}) {
    const ctx = this.context;
    if (!ctx) return;
    const extent = Math.max(size.x, size.z);
    const { css, px, py } = this._resize(strip ? size.z / extent : 1);
    const scale = px / css;
    this._extent = extent;
    const s = px / extent;
    const toCanvas = (x, z) => ({ x: x * s, y: z * s });
    // Aircraft over the airspace apron (beyond the map square) pin to its edge.
    const inset = 7 * scale;
    const place = item => {
      const c = toCanvas(item.x, item.z);
      return { x: Math.max(inset, Math.min(px - inset, c.x)), y: Math.max(inset, Math.min(py - inset, c.y)) };
    };
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, px, py);
    ctx.save();
    ctx.setTransform(s, 0, 0, s, 0, 0);
    paintVectorBase(ctx, meta, (x, z) => ({ x, y: z }), 1);
    this.image = overviewImage() ?? this.image;
    if (imageReady(this.image)) ctx.drawImage(this.image, 0, 0, size.x, size.z);
    // The Iron Bridge state (bridge-hud.js) over the terrain, under every marker.
    paintBridge(ctx, bridge, { nowMs, px: s });
    // Map event overlays (their presenters, map-events.js), likewise under the markers.
    paintMapEvents(ctx, mapEvents, { nowMs, px: s });
    ctx.restore();
    // Combat area outline.
    const area = meta?.combatArea;
    if (area) {
      const a = toCanvas(area.minX, area.minZ), b = toCanvas(area.maxX, area.maxZ);
      ctx.save(); ctx.setLineDash([6 * scale, 5 * scale]); ctx.strokeStyle = '#ff5b4c88'; ctx.lineWidth = 1.5 * scale;
      ctx.strokeRect(a.x, a.y, b.x - a.x, b.y - a.y); ctx.restore();
    }
    // Grid.
    ctx.strokeStyle = '#ffffff12'; ctx.lineWidth = 1;
    for (let g = 1; g < 6; g++) {
      const v = px * g / 6;
      ctx.beginPath(); ctx.moveTo(v, 0); ctx.lineTo(v, px); ctx.moveTo(0, v); ctx.lineTo(px, v); ctx.stroke();
    }
    const pulse = (Math.sin(nowMs / 160) + 1) * 0.75;
    const sorted = sortItems(items);
    // Flags and HQs are fixed; hull and spawn badges that land on a flag diamond, an HQ or each other step
    // aside (a short leader line keeps the true spot), so flag letters stay readable.
    const fixed = [];
    const badges = [];
    for (const item of sorted) {
      const c = place(item);
      if (item.kind === 'flag') fixed.push({ x: c.x, y: c.y, r: 15 * scale });
      else if (item.kind === 'hq') fixed.push({ x: c.x, y: c.y, r: 12 * scale });
      else if (item.kind === 'vehicle') badges.push({ item, x: c.x, y: c.y, ox: c.x, oy: c.y, r: 9.5 * scale });
    }
    const spawnEntries = [];
    // Phone deploy maps (150-220 px) shrink the spawn badges with the map, so they do not bury the terrain.
    const badgeScale = scale * Math.max(0.65, Math.min(1, css / 320));
    for (const spawn of spawns || []) {
      if (!Number.isFinite(spawn.x) || !Number.isFinite(spawn.z)) continue;
      const c = toCanvas(spawn.x, spawn.z);
      const active = selected === spawn.spawn;
      // Hull spawns crowd the HQ apron: smaller badges leave the terrain and each other readable.
      const r = (active ? 16 : spawn.kind === 'vehicle' ? 11 : 13) * badgeScale;
      spawnEntries.push({ spawn, active, x: c.x, y: c.y, ox: c.x, oy: c.y, r });
      // Flag and HQ spawns are the flag / HQ itself and stay put; squad and hull spawns are badges.
      if (spawn.kind === 'flag' || spawn.kind === 'hq') fixed.push({ x: c.x, y: c.y, r: r + 1 });
    }
    const spawnBadges = spawnEntries.filter(e => e.spawn.kind !== 'flag' && e.spawn.kind !== 'hq');
    // A hull with a spawn badge on it is the same marker twice: the spawn badge replaces it.
    const spawnHulls = new Set(spawnBadges.filter(b => b.spawn.kind === 'vehicle').map(b => String(b.spawn.id)));
    // Likewise a spawn beacon offered as a spawn shows as its spawn badge only.
    const spawnBeacons = new Set(spawnBadges.filter(b => b.spawn.kind === 'beacon').map(b => String(b.spawn.id)));
    const movable = [...badges.filter(b => !spawnHulls.has(String(b.item.id))), ...spawnBadges];
    declutter(movable, fixed, { px, maxShift: (spawnEntries.length ? 44 : 30) * scale });
    this.flagHits = [];
    paintContacts(ctx, contacts, place, { scale: 1.15 * scale, nowMs });
    for (const item of sorted) {
      if (item.kind === 'front') { paintFrontLine(ctx, item, toCanvas(item.a.x, item.a.z), toCanvas(item.b.x, item.b.z), scale); continue; }
      const c = place(item);
      if (item.kind === 'flag') {
        paintFlag(ctx, item, c, item.radius * s, { letterSize: 15 * scale, pulse: item.contested || item.order ? pulse : 0 });
        if (bridge && item.id === bridge.flag) paintBridgeFlag(ctx, bridge, c, { size: (15 * scale + 6) * 0.71, nowMs, scale });
        this.flagHits.push({ id: item.id, u: c.x / px, v: c.y / px, r: Math.min(0.12, item.radius * s / px) });
      } else if (item.kind === 'hq') {
        ctx.beginPath(); ctx.arc(c.x, c.y, item.radius * s, 0, Math.PI * 2);
        ctx.fillStyle = `${toneColor(item.rel)}1f`; ctx.fill();
        ctx.setLineDash([4 * scale, 4 * scale]); ctx.strokeStyle = `${toneColor(item.rel)}99`; ctx.lineWidth = 1.5 * scale; ctx.stroke(); ctx.setLineDash([]);
        paintUnit(ctx, item, c, 0, 1.15 * scale);
      } else if (item.kind === 'vehicle') {
        const badge = badges.find(b => b.item === item);
        if (!badge || spawnHulls.has(String(item.id))) continue;
        leader(ctx, badge, scale);
        paintUnit(ctx, item, { x: badge.x, y: badge.y }, item.yaw ?? 0, 1.1 * scale);
      } else {
        if (item.kind === 'sensor' && item.radius > 0) paintSensorRing(ctx, c, item.radius * s, toneColor(item.rel), scale);
        if (item.kind === 'beacon' && spawnBeacons.has(String(item.id))) continue;
        paintUnit(ctx, item, c, item.kind === 'self' ? item.yaw : item.yaw ?? 0, 1.1 * scale);
      }
    }
    this.spawnHits = [];
    for (const entry of spawnEntries) {
      const { spawn, active, r } = entry;
      leader(ctx, entry, scale);
      ctx.save();
      ctx.beginPath(); ctx.arc(entry.x, entry.y, r, 0, Math.PI * 2);
      ctx.fillStyle = spawn.ok ? (active ? '#ffd166' : '#0d1a22e8') : '#2a1d1de0';
      ctx.fill();
      ctx.lineWidth = (active ? 3 : 2) * scale;
      ctx.strokeStyle = spawn.ok ? (active ? '#fff7d6' : CQ_COLORS.own) : '#8a5151';
      ctx.stroke();
      const glyph = spawn.kind === 'hq' ? 'hq' : spawn.kind === 'squad' ? 'squad' : spawn.kind === 'beacon' ? 'beacon'
        : spawn.kind === 'vehicle' ? (spawn.type || 'tank') : null;
      if (glyph) drawIcon(ctx, glyph, entry.x, entry.y, r * 1.15, active ? '#101418' : spawn.ok ? CQ_COLORS.own : '#9a7070');
      else {
        ctx.fillStyle = active ? '#101418' : spawn.ok ? CQ_COLORS.own : '#9a7070';
        ctx.font = `800 ${r * 1.1}px "Rajdhani", system-ui, sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText(spawn.letter ?? spawn.id, entry.x, entry.y + 1);
      }
      ctx.restore();
      this.spawnHits.push({ spawn: spawn.spawn, u: entry.x / px, v: entry.y / px });
    }
    // Flag names last, on top of every marker: shrunk on small maps (phone deploy / landscape full map), placed
    // below, above or beside the flag where no badge, HQ or other name sits, and on a dark plate.
    if (labels && css >= LABEL_MIN_MAP_PX) {
      const labelPx = Math.max(LABEL_MIN_PX, Math.min(LABEL_MAX_PX, css / 32)) * scale;
      const blockers = [...movable, ...fixed].map(b => ({ left: b.x - b.r, right: b.x + b.r, top: b.y - b.r, bottom: b.y + b.r }));
      const labelRects = [];
      const hit = (a, b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
      ctx.font = `700 ${labelPx}px "Rajdhani", system-ui, sans-serif`;
      ctx.textAlign = 'center'; ctx.textBaseline = 'top';
      for (const item of sorted) {
        if (item.kind !== 'flag' || !item.name) continue;
        const c = toCanvas(item.x, item.z);
        const text = item.name.toUpperCase();
        // The bridge flag's name carries the bridge state ("IRON BRIDGE · DOWN").
        const note = bridge?.note && item.id === bridge.flag ? ` · ${bridge.note}` : '';
        const w = ctx.measureText(text + note).width + 8 * scale, h = labelPx * 1.25;
        const gap = Math.max(item.radius * s, 12 * scale) + 5 * scale;
        const inside = r => r.left >= 0 && r.right <= px && r.top >= 0 && r.bottom <= py;
        const at = (cx, top) => { const x = Math.max(w / 2 + 2 * scale, Math.min(px - w / 2 - 2 * scale, cx)); return { x, left: x - w / 2, right: x + w / 2, top, bottom: top + h }; };
        const candidates = [at(c.x, c.y + gap), at(c.x, c.y - gap - h), at(c.x + gap + w / 2, c.y - h / 2), at(c.x - gap - w / 2, c.y - h / 2),
          at(c.x, c.y + gap + 16 * scale), at(c.x, c.y - gap - h - 16 * scale)].filter(inside);
        const clearOfLabels = candidates.filter(r => !labelRects.some(o => hit(r, o)));
        const spot = clearOfLabels.find(r => !blockers.some(o => hit(r, o))) ?? clearOfLabels[0];
        if (!spot) continue;
        labelRects.push(spot);
        ctx.fillStyle = '#081016b8';
        ctx.fillRect(spot.left, spot.top - 1 * scale, w, h);
        // With a note, the name and its note are drawn left to right from the plate's start.
        const noteW = note ? ctx.measureText(note).width : 0, nameX = spot.x - noteW / 2;
        ctx.lineWidth = 3 * scale; ctx.strokeStyle = '#081016e0'; ctx.strokeText(text, nameX, spot.top + 1 * scale);
        ctx.fillStyle = '#eef3f6'; ctx.fillText(text, nameX, spot.top + 1 * scale);
        if (note) {
          const noteX = nameX + ctx.measureText(text).width / 2 + noteW / 2;
          ctx.strokeText(note, noteX, spot.top + 1 * scale);
          ctx.fillStyle = bridge.noteColor; ctx.fillText(note, noteX, spot.top + 1 * scale);
        }
      }
    }
    // A map event tool's preview (the call-in designator's target), in world metres, over every marker.
    if (typeof overlay === 'function') {
      ctx.save();
      try { ctx.setTransform(s, 0, 0, s, 0, 0); overlay(ctx, { nowMs, px: s }); } finally { ctx.restore(); }
    }
  }
}

/** A thin line from a displaced badge back to its true map position. */
function leader(ctx, badge, scale) {
  if (Math.hypot(badge.x - badge.ox, badge.y - badge.oy) < 1) return;
  ctx.save();
  ctx.beginPath(); ctx.moveTo(badge.ox, badge.oy); ctx.lineTo(badge.x, badge.y);
  ctx.strokeStyle = '#eef3f6b0'; ctx.lineWidth = 1.2 * scale; ctx.stroke();
  ctx.beginPath(); ctx.arc(badge.ox, badge.oy, 2 * scale, 0, Math.PI * 2); ctx.fillStyle = '#eef3f6'; ctx.fill();
  ctx.restore();
}

/**
 * Push movable badges (circles {x, y, r}) off the fixed markers and off each
 * other, at most `maxShift` px from their true spot and inside the map square.
 * Deterministic: a badge exactly on a marker steps toward the map centre's
 * opposite side (outward), ties broken by list order.
 */
export function declutter(movable, fixed, { px, maxShift = 30, iterations = 24, margin = 2 } = {}) {
  const push = (b, dx, dy, need) => {
    let d = Math.hypot(dx, dy);
    if (d < 1e-3) { const out = Math.atan2(b.oy - px / 2, b.ox - px / 2) || 0; dx = Math.cos(out); dy = Math.sin(out); d = 1; }
    b.x += dx / d * need; b.y += dy / d * need;
  };
  for (let it = 0; it < iterations; it++) {
    let moved = false;
    for (let i = 0; i < movable.length; i++) {
      const b = movable[i];
      for (const f of fixed) {
        const need = b.r + f.r + margin - Math.hypot(b.x - f.x, b.y - f.y);
        if (need > 0.25) { push(b, b.x - f.x, b.y - f.y, need); moved = true; }
      }
      for (let j = 0; j < i; j++) {
        const o = movable[j];
        const need = b.r + o.r + margin - Math.hypot(b.x - o.x, b.y - o.y);
        if (need > 0.25) {
          // Split the step, the later badge moving more, so equal spots separate deterministically.
          const dx = b.x - o.x || (i - j), dy = b.y - o.y;
          push(b, dx, dy, need * 0.6); push(o, -dx, -dy, need * 0.4); moved = true;
        }
      }
    }
    for (const b of movable) {
      const dx = b.x - b.ox, dy = b.y - b.oy, d = Math.hypot(dx, dy);
      if (d > maxShift) { b.x = b.ox + dx / d * maxShift; b.y = b.oy + dy / d * maxShift; }
      b.x = Math.max(b.r, Math.min(px - b.r, b.x)); b.y = Math.max(b.r, Math.min(px - b.r, b.y));
    }
    if (!moved) break;
  }
  return movable;
}

/** Full-map order cursor speed for a fully deflected pad stick (share of the map per second). */
const CURSOR_STICK_RATE = 0.7;

/**
 * Full-screen map overlay toggled with the bigMap binding (M) or the touch map
 * button. A squad leader orders the squad from it (docs/conquest.md "Squad
 * orders and the comm rose"): a click or tap on a flag sends `{order: id}`,
 * on the current order flag `{order: ''}` clears it. With a locked pointer or
 * a pad a cursor (the Input UI capture) does the pointing.
 */
export class BigMap {
  constructor(parent, { onOrder = null, launcher = null, onClose = null } = {}) {
    this.onOrder = onOrder;
    this.launcher = launcher;
    this.orders = { leader: false, orderFlag: null };
    this.root = el('section', 'cq-bigmap', parent);
    this.root.hidden = true;
    this.root.setAttribute('aria-label', 'Battlefield map');
    const panel = el('div', 'cq-bigmap-panel', this.root);
    const head = el('div', 'cq-bigmap-head', panel);
    el('h2', '', head).textContent = 'BATTLEFIELD';
    this.hint = el('span', 'cq-bigmap-hint', head);
    this.mode = el('button', 'cq-bigmap-mode', head);
    this.mode.type = 'button';
    this.mode.hidden = true;
    this.mode.addEventListener('click', () => this.toggleMode());
    this.close = el('button', 'cq-bigmap-close', head);
    this.close.type = 'button';
    this.close.textContent = '✕';
    this.close.setAttribute('aria-label', 'Close map');
    this.close.addEventListener('click', () => onClose ? onClose() : this.setOpen(false));
    // `tool` (a map event's designator: {active, pick(x, z), hoverAt(x, z), paint(ctx, opts), hint()}) takes picks first.
    this.tool = null;
    this.map = new NorthUpMap(panel, 'cq-northmap cq-bigmap-map', { onFlag: id => this.orderFlag(id),
      onPoint: at => this.open && this.activeTool?.pick(at.x, at.z) === true,
      onHover: at => this.activeTool?.hoverAt?.(at?.x, at?.z) });
    // Order cursor (locked pointer / pad), in 0..1 map coordinates.
    this.cursor = el('i', 'cq-bigmap-cursor', this.map.root);
    this.cursor.hidden = true;
    this.cursorAt = { u: 0.5, v: 0.5 };
    const legend = el('div', 'cq-bigmap-legend', panel);
    for (const [cls, text] of [['own', 'FRIENDLY'], ['squad', 'SQUAD'], ['enemy', 'ENEMY FLAG'], ['spotted', 'SPOTTED'], ['neutral', 'NEUTRAL']]) {
      const item = el('span', `cq-legend cq-legend-${cls}`, legend);
      el('i', '', item);
      el('span', '', item).textContent = text;
    }
    this.open = false;
  }

  setOpen(open) {
    this.open = !!open;
    this.launcher?.reset();
    this.root.hidden = !this.open;
    if (this.open) this.cursorAt = { u: 0.5, v: 0.5 };
    this.showCursor(false);
    return this.open;
  }

  /** Leaders can switch back to orders or their team's call-in while operating the truck. */
  get activeTool() {
    if (this.launcher?.active) return this.launcher;
    return this.tool?.active ? this.tool : null;
  }

  toggleMode() {
    if (!this.open || !this.launcher?.row || !this.orders.leader) return false;
    this.launcher.squad = !this.launcher.squad;
    this.launcher.hover = null;
    this._placeCursor();
    this.setOrders(this.orders);
    return true;
  }

  /** Who may order and on which flag the order stands ({leader, orderFlag}); the head hint follows. */
  setOrders({ leader = false, orderFlag = null } = {}) {
    this.orders = { leader: !!leader, orderFlag: orderFlag ?? null };
    if (this.launcher && !leader) this.launcher.squad = false;
    this.mode.hidden = !(this.launcher?.row && leader);
    if (!this.mode.hidden) {
      const key = promptLabel('vehicleWeaponNext', { pad: 'Y', touch: '' });
      const label = (key ? key + ' · ' : '') + (this.launcher.active ? 'SQUAD' : 'LAUNCHER');
      if (this.mode.textContent !== label) this.mode.textContent = label;
    }
    this.root.dataset.launcher = String(!!this.launcher?.active);
    const hint = !this.open ? '' : this.activeTool ? this.activeTool.hint()
      : leader ? (orderFlag ? `SQUAD ORDER ${orderFlag} · PICK A FLAG · SAME FLAG CLEARS` : 'PICK A FLAG TO ORDER YOUR SQUAD')
        : 'SQUAD LEADERS ORDER FROM THIS MAP';
    if (this.hint.textContent !== hint) this.hint.textContent = hint;
    this.root.dataset.leader = String(!!leader);
  }

  /** A pick on a flag: the leader's order (the standing order flag clears it). */
  orderFlag(id) {
    if (!this.open || !this.orders.leader || !id || typeof this.onOrder !== 'function') return false;
    this.onOrder(id === this.orders.orderFlag ? '' : id);
    return true;
  }

  showCursor(on) { this.cursor.hidden = !on; this.cursorVisible = !!on; this._placeCursor(); }

  /** Locked mouse pixels move the cursor across the map. */
  steerCursor(dx, dy) {
    const size = this.map.canvas.getBoundingClientRect?.()?.width || this.map._px || 560;
    this._moveCursor(dx / size, dy / size);
  }

  /** Pad stick: a rate across the map. */
  stickCursor(x, y, dt) {
    const step = CURSOR_STICK_RATE * Math.max(0, Math.min(0.05, Number(dt) || 0));
    this._moveCursor(x * step, y * step);
  }

  /** LMB / RT with the cursor up: pick the flag under it. */
  clickCursor() {
    if (this.activeTool) { const at = this.map.worldAt(this.cursorAt.u, this.cursorAt.v); if (this.activeTool.pick(at.x, at.z) === true) return true; }
    return this.orderFlag(this.map.flagAt(this.cursorAt.u, this.cursorAt.v));
  }

  _moveCursor(du, dv) {
    this.cursorAt = { u: Math.max(0, Math.min(1, this.cursorAt.u + du)), v: Math.max(0, Math.min(1, this.cursorAt.v + dv)) };
    this._placeCursor();
  }

  _placeCursor() {
    if (!this.cursorVisible) return;
    this.cursor.style.left = `${(this.cursorAt.u * 100).toFixed(2)}%`;
    this.cursor.style.top = `${(this.cursorAt.v * 100).toFixed(2)}%`;
    if (this.activeTool) { const at = this.map.worldAt(this.cursorAt.u, this.cursorAt.v); this.activeTool.hoverAt?.(at.x, at.z); }
    const over = this.map.flagAt(this.cursorAt.u, this.cursorAt.v);
    this.cursor.dataset.over = String(!!over);
  }
  toggle() { return this.setOpen(!this.open); }

  draw(args) {
    if (!this.open) return;
    const tool = this.activeTool;
    this.map.draw(tool ? { ...args, overlay: (ctx, opts) => tool.paint(ctx, opts) } : args);
  }
}
