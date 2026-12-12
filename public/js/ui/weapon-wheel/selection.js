import {
  direction, headsToTray, HUB_RADIUS, insideTray, trayCardAt, trayFrame,
  WHEEL_COMMIT_RADIUS, WHEEL_DEAD_ZONE, WHEEL_REACH,
} from './geometry.js';

export const WHEEL_SEGMENT_LIMIT = 8;
const kitEntries = list => list.length > 0 && list.every(entry => entry.role);

/** Clockwise visual order and the actual entry indices for each tile.
 * A kit keeps the issued order, including gadgets without a weapon slot. */
export function wheelSegments(entries) {
  const list = Array.isArray(entries) ? entries : [];
  const kit = kitEntries(list);
  const indices = list.map((_, i) => i);
  if (!kit) indices.sort((a, b) => (list[a].order ?? a) - (list[b].order ?? b) || a - b);
  const grouped = !kit && list.length > WHEEL_SEGMENT_LIMIT && list.every(entry => entry.group);
  const groups = new Map(), segments = [];
  for (const index of indices) {
    const entry = list[index];
    const key = grouped ? entry.group : entry.id;
    if (grouped && groups.has(key)) {
      groups.get(key).members.push(index);
      continue;
    }
    const segment = { key, caption: (kit ? entry.role : entry.groupLabel) || '',
      group: entry.group || null, members: [index] };
    segments.push(segment);
    groups.set(key, segment);
  }
  return segments;
}

const fields = ['id', 'name', 'ammo', 'key', 'role', 'group', 'groupLabel', 'order', 'owned',
  'current', 'empty', 'dry', 'icon', 'cls', 'deployable'];

export function sameEntries(a, b) {
  return a.length === b.length && a.every((entry, i) => fields.every(key => entry[key] === b[i][key]));
}

/** One opening owns its tentative choices. Persistent category preferences
 * change only when the session acknowledges an actual selection. */
export class WheelSelection {
  constructor() {
    this.memory = new Map();
    this.entries = [];
    this.segments = [];
    this.choices = [];
    this.preview = new Map();
    this.reset();
  }

  reset() {
    this.selected = this.active = this.expanded = -1;
    this.onCard = false;
    this.preview.clear();
    this.recenter();
  }

  recenter() {
    this.anchor = null;
    this.x = this.y = 0;
  }

  update(list) {
    const selectedId = this.entries[this.selected]?.id;
    const expandedKey = this.segments[this.expanded]?.key;
    this.entries = list.map(item => ({ ...item }));
    this.segments = wheelSegments(this.entries);
    this.kit = kitEntries(list);
    this.grouped = this.segments.some(s => s.members.length > 1);
    this.equipped = list.findIndex(entry => entry.current);
    this.choices = this.segments.map(({ key, group, members }) => {
      const byId = id => id && members.find(i => list[i].id === id && list[i].owned);
      return byId(this.preview.get(key))
        ?? members.find(i => list[i].current)
        ?? byId(this.memory.get(group))
        ?? members.find(i => list[i].owned && !list[i].empty)
        ?? members.find(i => list[i].owned) ?? members[0];
    });
    this.selected = list.findIndex(entry => entry.id === selectedId);
    this.active = this.segmentOf(this.selected);
    if (this.active >= 0) this.choices[this.active] = this.selected;
    this.expanded = this.segments.findIndex(s => s.key === expandedKey && s.members.length > 1);
    this.anchor = null;
  }

  segmentOf(index) {
    return this.segments.findIndex(s => s.members.includes(index));
  }

  remember(index) {
    const entry = this.entries[index];
    if (entry?.owned && entry.group) this.memory.set(entry.group, entry.id);
  }

  get tray() {
    const at = this.active < 0 ? this.expanded : this.active;
    return this.segments[at]?.members.length > 1 ? at : -1;
  }

  cards(frame) {
    const segment = this.tray;
    return segment < 0 ? null : trayFrame(frame, segment, this.segments.length, this.segments[segment].members.length);
  }

  select(index, onCard = false) {
    const next = Number.isInteger(index) && this.entries[index] ? index : -1;
    if (next === this.selected && this.onCard === onCard) return false;
    this.onCard = onCard;
    this.selected = next;
    this.active = this.segmentOf(next);
    if (this.active >= 0) {
      this.choices[this.active] = next;
      this.preview.set(this.segments[this.active].key, this.entries[next].id);
      if (this.expanded !== this.active) this.expanded = -1;
    }
    return true;
  }

  step(delta) {
    if (!Number.isInteger(delta) || !delta || this.entries.length < 2) return -1;
    const group = this.segments[this.active]?.members;
    const pointed = Math.hypot(this.x, this.y) >= WHEEL_DEAD_ZONE;
    const order = pointed && group?.length > 1 ? group : this.segments.flatMap(s => s.members);
    const from = Math.max(0, order.indexOf(this.selected));
    return order[((from + delta) % order.length + order.length) % order.length];
  }

  // Resolve a position once, including on pointer-up. Returning the card
  // separately prevents a finger in the tray gutter from equipping an item.
  aim(x, y, { absolute = false, commitOutward = !absolute, released = false, device } = {}, frame, tray) {
    const previous = Math.hypot(this.x, this.y);
    const length = Math.hypot(x, y);
    const scale = absolute || length <= WHEEL_REACH ? 1 : WHEEL_REACH / length;
    x *= scale;
    y *= scale;
    const movement = Math.hypot(x - this.x, y - this.y);
    this.x = x;
    this.y = y;
    const px = frame.cx + x * frame.radius, py = frame.cy + y * frame.radius;
    const card = trayCardAt(tray, px, py);
    if (card >= 0) return { index: this.segments[this.tray].members[card], card: true };
    if (insideTray(tray, px, py)) return { index: this.selected };
    // On a phone the shortest route to a card may cross an adjacent
    // sector. A continuous drag keeps the original tray until the pointer
    // turns away. A fresh jump to another sector or a release stays exact.
    const traveling = device !== 'gamepad' && !released && length > HUB_RADIUS &&
      (movement < .36 || length > 1) && headsToTray(tray, this.anchor, px, py);
    if (traveling) {
      // A circular sweep can initially point at the same tray. As soon
      // as it bends away from that line, resume angular selection.
      const dx = (px - this.anchor.x) / frame.radius, dy = (py - this.anchor.y) / frame.radius;
      const distance = Math.hypot(dx, dy);
      if (!this.anchor.axis && distance >= .08) this.anchor.axis = { x: dx / distance, y: dy / distance };
      const axis = this.anchor.axis;
      if (!axis || Math.abs(axis.x * dy - axis.y * dx) < .055) return { index: this.selected };
    }
    const segment = direction(x, y, this.segments.length, this.active, absolute);
    this.anchor = segment >= 0 && length <= 1 ? { x: px, y: py } : null;
    if (segment < 0) return { index: -1 };
    const index = this.choices[segment];
    // Crossing out of a category sideways is not a new flick. Return to the
    // ring to arm the next one. An absolute pointer never confirms on hover.
    const flick = commitOutward && !absolute && previous < WHEEL_COMMIT_RADIUS &&
      (previous < 1 || this.active === segment) &&
      length >= WHEEL_COMMIT_RADIUS && this.segments[segment].members.length === 1 && this.entries[index].owned;
    return { index, flick };
  }
}
