/** Circular, heading-up minimap with a rotating compass ring (bottom left). */
import { el } from '../hud-support.js';
import { hudSize } from '../hud-scale.js';
import { minimapPlacement } from '../conquest-hud-state.js';
import { imageReady, overviewImage, paintFlag, paintFrontLine, paintSensorRing, paintUnit, paintVectorBase, sortItems, toneColor } from './map-painter.js';
import { paintBridge, paintBridgeFlag } from './bridge-hud.js';
import { paintMapEvents } from './map-events.js';
import { paintContacts } from '../../invasion/hud/radar.js';

export const MINIMAP_RANGE_M = 170;
/** Invasion fights at closer quarters and shows every enemy: nearer in, so that a squad is more than one blot. */
export const INVASION_RANGE_M = 120;

export class Minimap {
  constructor(parent, { onOpen = null } = {}) {
    this.root = el('div', 'cq-minimap', parent);
    this.root.setAttribute('role', 'img');
    this.root.setAttribute('aria-label', 'Minimap: flags, squad, team, spotted enemies and vehicles around you');
    this.canvas = el('canvas', 'cq-minimap-canvas', this.root);
    this.ring = el('div', 'cq-minimap-ring', this.root);
    this.compass = {};
    for (const dir of ['N', 'E', 'S', 'W']) {
      const n = el('span', `cq-compass cq-compass-${dir}`, this.ring);
      n.textContent = dir;
      this.compass[dir] = n;
    }
    this.context = this.canvas.getContext?.('2d') ?? null;
    this.image = overviewImage();
    if (onOpen) this.root.addEventListener('click', () => onOpen());
    this._px = 0;
    // root.clientWidth, cached while a ResizeObserver watches the root: reading it
    // every frame after the HUD's DOM writes forced a synchronous style and layout pass.
    this._css = null;
    this._transforms = {};
    const win = this.root.ownerDocument?.defaultView;
    if (typeof win?.ResizeObserver === 'function') {
      this._sizeObserver = new win.ResizeObserver(() => { this._css = null; });
      this._sizeObserver.observe(this.root);
    }
  }

  /** Measure the root again on the next draw (a layout change the caller knows about, such as touch mode). */
  invalidateSize() { this._css = null; }

  _resize() {
    let css = this._css;
    if (css === null) {
      css = this.root.clientWidth;
      if (this._sizeObserver) this._css = css;
    }
    css ||= 184;
    const dpr = Math.min(2, (globalThis.devicePixelRatio || 1) * hudSize.scale);
    const px = Math.round(css * dpr);
    if (px !== this._px) { this._px = px; this.canvas.width = px; this.canvas.height = px; }
    return { css, px, dpr };
  }

  /** items: mapItems(); center: self position; yaw: view yaw; contacts: Invasion's enemies (invasion/hud/radar.js). */
  draw({ items = [], center = null, yaw = 0, size = { x: 768, z: 768 }, meta = null, rangeM = MINIMAP_RANGE_M, nowMs = 0, bridge = null, mapEvents = null, attack = null, contacts = null } = {}) {
    const ctx = this.context;
    if (!ctx || !center) return;
    const { css, px } = this._resize();
    const R = px / 2;
    const s = R / rangeM;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, px, px);
    ctx.save();
    ctx.beginPath(); ctx.arc(R, R, R - 1, 0, Math.PI * 2); ctx.clip();
    const c = Math.cos(yaw), sn = Math.sin(yaw);
    const a = s * c, b = s * sn, cc = -s * sn, d = s * c;
    ctx.setTransform(a, b, cc, d, R - (a * center.x + cc * center.z), R - (b * center.x + d * center.z));
    paintVectorBase(ctx, meta, (x, z) => ({ x, y: z }), 1);
    this.image = overviewImage() ?? this.image;
    if (imageReady(this.image)) {
      ctx.globalAlpha = 0.92;
      ctx.drawImage(this.image, 0, 0, size.x, size.z);
      ctx.globalAlpha = 1;
    }
    // The Iron Bridge state (bridge-hud.js) over the terrain, under every marker.
    paintBridge(ctx, bridge, { nowMs, px: s });
    // Map event overlays (their presenters, map-events.js), likewise under the markers.
    paintMapEvents(ctx, mapEvents, { nowMs, px: s });
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    // Range rings for scale.
    ctx.strokeStyle = '#ffffff1c'; ctx.lineWidth = 1;
    for (const f of [0.5, 1]) { ctx.beginPath(); ctx.arc(R, R, (R - 2) * f, 0, Math.PI * 2); ctx.stroke(); }
    const scale = px / css;
    const pulse = (Math.sin(nowMs / 160) + 1) * 0.75;
    // Enemies under every friendly marker; a boss or fabricator out of range stays on the rim, so its direction is known.
    paintContacts(ctx, contacts, contact => {
      const p = minimapPlacement(contact, center, yaw, s), dist = Math.hypot(p.x, p.y), max = R - 6 * scale;
      if (dist <= max) return { x: R + p.x, y: R + p.y };
      return contact.pinned ? { x: R + p.x / dist * max, y: R + p.y / dist * max } : null;
    }, { scale, nowMs });
    for (const item of sortItems(items)) {
      const p = minimapPlacement(item, center, yaw, s);
      const pos = { x: R + p.x, y: R + p.y };
      if (item.kind === 'front') {
        const ends = [item.a, item.b].map(e => minimapPlacement(e, center, yaw, s));
        paintFrontLine(ctx, item, { x: R + ends[0].x, y: R + ends[0].y }, { x: R + ends[1].x, y: R + ends[1].y }, scale);
        continue;
      }
      if (item.kind === 'aura') {
        // The Medic's heal aura reach (KIT_ROLE_RULES.healRadius) around the player.
        // Never smaller than a readable ring around the self arrow.
        ctx.beginPath(); ctx.arc(pos.x, pos.y, Math.max(11 * scale, item.radius * s), 0, Math.PI * 2);
        ctx.fillStyle = '#7ef29a14'; ctx.fill();
        ctx.setLineDash([3 * scale, 3 * scale]); ctx.strokeStyle = '#7ef29acc'; ctx.lineWidth = 1.2 * scale; ctx.stroke(); ctx.setLineDash([]);
        continue;
      }
      // A Recon motion sensor's reach, under its dot.
      if (item.kind === 'sensor' && item.radius > 0) paintSensorRing(ctx, pos, item.radius * s, toneColor(item.rel), scale);
      if (item.kind === 'flag') {
        // Flags past the rim stay pinned to the edge so direction is always readable.
        const dist = Math.hypot(p.x, p.y), max = R - 12 * scale;
        if (dist > max) { pos.x = R + p.x / dist * max; pos.y = R + p.y / dist * max; }
        paintFlag(ctx, item, pos, dist > max ? 0 : item.radius * s, { letterSize: 10 * scale, pulse: item.contested || item.order ? pulse : 0 });
        if (bridge && item.id === bridge.flag && dist <= max) {
          const q = minimapPlacement({ ...item, x: item.x + 10 }, center, yaw, s);
          paintBridgeFlag(ctx, bridge, pos, { size: (10 * scale + 6) * 0.71, dir: { x: q.x - p.x, y: q.y - p.y }, nowMs, scale });
        }
      } else if (item.kind === 'hq') {
        const dist = Math.hypot(p.x, p.y);
        if (dist > R - 10 * scale) continue;
        paintUnit(ctx, item, pos, 0, 0.8 * scale);
      } else if (item.kind === 'event') {
        // A map event badge past the rim stays pinned to the edge, as a flag.
        const dist = Math.hypot(p.x, p.y), max = R - 12 * scale;
        if (dist > max) { pos.x = R + p.x / dist * max; pos.y = R + p.y / dist * max; }
        paintUnit(ctx, item, pos, 0, 0.85 * scale);
      } else {
        if (Math.hypot(p.x, p.y) > R - 4 * scale) continue;
        paintUnit(ctx, item, pos, item.kind === 'self' ? 0 : -p.heading, scale);
      }
    }
    ctx.restore();
    // Compass letters ride the rim opposite the rotation.
    const rim = css / 2 + 1;
    for (const [dir, angle] of [['N', 0], ['E', -Math.PI / 2], ['S', Math.PI], ['W', Math.PI / 2]]) {
      // World direction at yaw `angle` relative to the view: screen bearing = angle - yaw (left positive).
      const bearing = angle - yaw;
      const x = -Math.sin(bearing) * rim, y = -Math.cos(bearing) * rim;
      const transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
      if (this._transforms[dir] !== transform) { this._transforms[dir] = transform; this.compass[dir].style.transform = transform; }
      // Invasion: `attack` rows (N, E, S) mark where the Choir comes in and what stays shut.
      const mark = attack?.find(row => row.letter === dir)?.state;
      const state = mark === 'push' || mark === 'closed' ? mark : '';
      if ((this.compass[dir].dataset.attack ?? '') !== state) this.compass[dir].dataset.attack = state;
    }
  }

  dispose() { this._sizeObserver?.disconnect(); this._sizeObserver = null; }
}
