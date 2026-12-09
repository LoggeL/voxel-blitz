/**
 * Objective banners (captured, lost, under attack, ticket low, match end),
 * the restricted / out-of-bounds countdown and the incoming-lock warning.
 */
import { el } from '../hud-support.js';
import { bannerCountdown } from './bridge-hud.js';
import { svgIcon } from './icons.js';

export const BANNER_MS = 2800;
const REPEAT_MS = 6000;
const QUEUE_MAX = 3;

/**
 * Pure banner scheduling: a higher priority banner replaces the shown one,
 * others queue (bounded); a key already shown within REPEAT_MS is dropped so
 * oscillating flag_state events cannot spam "under attack".
 */
export function scheduleBanner(state, banner, nowMs) {
  const ticked = tickBanners(state, nowMs);
  const next = { current: ticked.current, queue: [...ticked.queue], seen: new Map(ticked.seen) };
  for (const [key, at] of next.seen) if (nowMs - at > REPEAT_MS) next.seen.delete(key);
  if (banner) {
    if (next.seen.has(banner.key) && banner.priority < 9) return next;
    // A later stage of the same story (the bridge going down) drops its earlier banners, shown or queued.
    if (Array.isArray(banner.supersedes) && banner.supersedes.length) {
      const gone = new Set(banner.supersedes);
      next.queue = next.queue.filter(b => !gone.has(b.key));
      if (next.current && gone.has(next.current.key)) next.current = null;
    }
    next.seen.set(banner.key, nowMs);
    const entry = { ...banner, at: nowMs };
    if (!next.current || banner.priority > next.current.priority) {
      if (next.current && next.current.priority < 9) next.queue.unshift(next.current);
      next.current = entry;
    } else {
      next.queue.push(entry);
      next.queue.sort((a, b) => b.priority - a.priority);
      next.queue.length = Math.min(next.queue.length, QUEUE_MAX);
    }
  }
  return next;
}

/** Advance the schedule without a new banner (expiry and queue pop). */
export function tickBanners(state, nowMs) {
  if (!state.current || nowMs - state.current.at < (state.current.holdMs ?? BANNER_MS)) return state;
  const queue = [...state.queue];
  const head = queue.shift();
  return { current: head ? { ...head, at: nowMs } : null, queue, seen: state.seen };
}

/**
 * Detail line of a banner with a countdown and / or a live location:
 * "<countdown label> 12 S · <detail> · 240 M NE" when the countdown names
 * itself, else "<detail> · 12 S" (the Iron Bridge), then the location.
 */
export function bannerDetailText(banner, cd, where = '') {
  const parts = [];
  if (cd?.label) parts.push(`${cd.label} ${cd.seconds} S`);
  if (banner?.detail) parts.push(banner.detail);
  if (cd && !cd.label) parts.push(`${cd.seconds} S`);
  if (where) parts.push(where);
  return parts.join(' · ');
}

export class Banners {
  constructor(parent) {
    this.root = el('div', 'cq-banner', parent);
    this.root.hidden = true;
    this.root.setAttribute('role', 'alert');
    // Glyph badge left of the text (map events, docs/design/conquest/events/framework/): hidden without `icon`.
    this.icon = el('span', 'cq-banner-icon', this.root);
    this.icon.hidden = true;
    this.title = el('div', 'cq-banner-title', this.root);
    this.detail = el('div', 'cq-banner-detail', this.root);
    // Countdown under a timed banner (the Iron Bridge collapse): seconds in the detail, a draining bar.
    this.bar = el('div', 'cq-banner-bar', this.root);
    el('i', '', this.bar);
    this.bar.hidden = true;
    this.state = { current: null, queue: [], seen: new Map() };
    this._shown = null;
  }

  push(banner, nowMs) { this.state = scheduleBanner(this.state, banner, nowMs); this.render(); this._countdown(nowMs); }
  update(nowMs) { this.state = tickBanners(this.state, nowMs); this.render(); this._countdown(nowMs); }

  _countdown(nowMs) {
    const banner = this.state.current;
    const cd = bannerCountdown(banner, nowMs);
    this.bar.hidden = !cd;
    // `where()` (map events): live distance and bearing to the event from the viewer, after the detail.
    const where = typeof banner?.where === 'function' ? banner.where() : '';
    if (!cd && !where) return;
    const text = bannerDetailText(banner, cd, where);
    if (this.detail.textContent !== text) this.detail.textContent = text;
    if (cd) this.bar.style.setProperty('--left', cd.fraction.toFixed(3));
  }

  /** A persistent banner (match end) that stays until cleared. */
  hold(banner, nowMs) {
    if (!banner) return;
    if (this.state.current?.key === banner.key) return;
    this.state = { current: { ...banner, at: nowMs, holdMs: Infinity }, queue: [], seen: this.state.seen };
    this.render();
  }

  render() {
    const banner = this.state.current;
    if (banner === this._shown) return;
    this._shown = banner;
    this.root.hidden = !banner;
    if (!banner) return;
    this.root.dataset.tone = banner.tone;
    this.root.dataset.outcome = banner.outcome || '';
    this.icon.textContent = '';
    const icon = banner.icon ? svgIcon(globalThis.document, banner.icon, 'cq-banner-glyph') : null;
    if (icon) this.icon.appendChild(icon);
    this.icon.hidden = !icon;
    this.root.dataset.icon = String(!!icon);
    this.title.textContent = banner.title;
    this.detail.textContent = banner.detail || '';
    this.root.classList.remove('is-in');
    void this.root.offsetWidth;
    this.root.classList.add('is-in');
  }

  clear() { this.state = { current: null, queue: [], seen: new Map() }; this.render(); }
}

/** Restricted area / out of bounds: big countdown from cq[4]. */
export class RestrictedOverlay {
  constructor(parent) {
    this.root = el('div', 'cq-restricted', parent);
    this.root.hidden = true;
    this.root.setAttribute('role', 'alert');
    this.title = el('div', 'cq-restricted-title', this.root);
    this.seconds = el('div', 'cq-restricted-seconds', this.root);
    this.detail = el('div', 'cq-restricted-detail', this.root);
    this._key = '';
  }

  update(model) {
    if (!model) { this.root.hidden = true; this._key = ''; return; }
    this.root.hidden = false;
    this.root.dataset.kind = model.kind || '';
    const key = `${model.title}|${model.seconds}`;
    if (key === this._key) return;
    this._key = key;
    this.title.textContent = model.title;
    this.seconds.textContent = String(model.seconds);
    this.detail.textContent = `${model.detail} · ${model.seconds} S`;
    this.root.style.setProperty('--urgency', model.urgency.toFixed(2));
  }
}

/** Incoming lock banner with a bearing arrow around the crosshair. */
export class LockWarning {
  constructor(parent) {
    this.root = el('div', 'cq-lock', parent);
    this.root.hidden = true;
    this.root.setAttribute('role', 'alert');
    this.label = el('div', 'cq-lock-label', this.root);
    this.bearing = el('div', 'cq-lock-bearing', parent);
    this.bearing.hidden = true;
    el('i', '', this.bearing);
  }

  update(lock) {
    if (!lock) { this.root.hidden = true; this.bearing.hidden = true; return; }
    this.root.hidden = false;
    this.root.dataset.state = String(lock.state);
    const text = `${lock.label}${lock.distance ? ` · ${Math.round(lock.distance)} M` : ''}`;
    if (this.label.textContent !== text) this.label.textContent = text;
    this.bearing.hidden = !Number.isFinite(lock.bearing);
    if (Number.isFinite(lock.bearing)) {
      this.bearing.dataset.state = String(lock.state);
      this.bearing.style.transform = `translate(-50%, -50%) rotate(${(lock.bearing * 180 / Math.PI).toFixed(1)}deg)`;
    }
  }
}

/** What the missile warning asks for, per phase (`missileWarning` in conquest-hud-state.js). */
const MISSILE_PROMPTS = Object.freeze({
  hold: 'HOLD FLARES', now: 'FLARE NOW', late: 'TOO LATE · BRACE', blinded: 'TRACKER BLINDED · BREAK AWAY', reloading: 'FLARES RELOADING · BREAK AWAY',
});

/**
 * Sight-guided missile coming in (design docs/design/wave-2026-12-05/vehicles-missile-counter/):
 * distance, a time-to-impact gauge with the flare window marked, the action
 * and an arrowhead around the crosshair toward the missile.
 */
export class MissileWarning {
  constructor(parent) {
    this.root = el('div', 'cq-missile', parent);
    this.root.hidden = true;
    this.root.setAttribute('role', 'alert');
    this.head = el('div', 'cq-missile-head', this.root);
    const gauge = el('div', 'cq-missile-gauge', this.root);
    el('span', 'cq-missile-impact', gauge).textContent = 'IMPACT';
    const track = el('div', 'cq-missile-track', gauge);
    this.band = el('i', 'cq-missile-window', track);
    this.marker = el('i', 'cq-missile-marker', track);
    const action = el('div', 'cq-missile-action', this.root);
    this.prompt = el('span', 'cq-missile-prompt', action);
    this.key = el('kbd', 'cq-missile-key', action);
    this.bearing = el('div', 'cq-lock-bearing cq-missile-bearing', parent);
    this.bearing.dataset.state = '3';
    this.bearing.hidden = true;
    el('i', '', this.bearing);
  }

  /** `key` is the countermeasure key label (empty on touch, where the FLARES button pulses). */
  update(model, { key = '' } = {}) {
    if (!model) { this.root.hidden = true; this.bearing.hidden = true; return; }
    this.root.hidden = false;
    this.root.dataset.phase = model.phase;
    this.bearing.dataset.phase = model.phase;
    const head = `${model.homing ? '2 MISSILES' : 'GUIDED MISSILE'} · ${model.distance} M`;
    if (this.head.textContent !== head) this.head.textContent = head;
    this.band.style.left = `${(model.window[0] * 100).toFixed(1)}%`;
    this.band.style.width = `${((model.window[1] - model.window[0]) * 100).toFixed(1)}%`;
    this.marker.style.left = `${(model.at * 100).toFixed(1)}%`;
    const mine = model.drives || model.phase === 'blinded';
    const prompt = mine ? MISSILE_PROMPTS[model.phase] : model.phase === 'now' ? 'PILOT: FLARES NOW' : 'INCOMING';
    if (this.prompt.textContent !== prompt) this.prompt.textContent = prompt;
    const cap = mine && (model.phase === 'now' || model.phase === 'hold') ? key : '';
    if (this.key.textContent !== cap) this.key.textContent = cap;
    this.key.hidden = !cap;
    this.bearing.hidden = !Number.isFinite(model.bearing);
    if (Number.isFinite(model.bearing)) this.bearing.style.transform = `translate(-50%, -50%) rotate(${(model.bearing * 180 / Math.PI).toFixed(1)}deg)`;
  }
}
