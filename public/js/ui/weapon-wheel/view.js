import { bindingLabel } from '../../keybindings.js';
import { el } from '../hud-support.js';
import { sectorPaths, wheelAngleForSlot, wheelFrame } from './geometry.js';

function setText(node, value) {
  if (node.textContent !== value) node.textContent = value;
}

function ammoNode(parent, cls) {
  const node = el('div', cls, parent);
  return { node, big: el('b', '', node), small: el('i', '', node) };
}

function ammoText(entry) {
  const ammo = entry?.ammo || '';
  const discs = entry?.id === 'glaive' && /^(\d+) \//.exec(ammo);
  return discs ? `${discs[1]} DISC${discs[1] === '1' ? '' : 'S'}` : ammo;
}

function patchAmmo(ammo, entry) {
  const text = ammoText(entry);
  const parts = /^(\S+)(.*)$/.exec(text);
  setText(ammo.big, parts?.[1] || '');
  setText(ammo.small, parts?.[2] || '');
  ammo.node.classList.toggle('is-word', /^[A-Z]/.test(text));
  ammo.node.classList.toggle('is-number', /^\d/.test(text));
}

function patchIcon(icon, entry) {
  if (entry?.icon) {
    if (icon.getAttribute('src') !== entry.icon) icon.setAttribute('src', entry.icon);
    if (icon.dataset.weaponId !== entry.id) icon.dataset.weaponId = entry.id;
  } else {
    icon.removeAttribute('src');
    icon.removeAttribute('data-weapon-id');
  }
}

// Separate the model number visually, while keeping the complete name in
// the accessible label. Both parts come from the supplied entry.
export function displayName(name = '') {
  const code = /^([A-Z]+-\d+[A-Z]?) (.+)$/.exec(name);
  if (code) return { title: code[2], code: code[1] };
  const suffix = /^(.+) (MK-[IVX]+|\.\d+|SMG|LMG)$/.exec(name);
  return suffix ? { title: suffix[1], code: suffix[2] } : { title: name, code: '' };
}

function itemContent(node) {
  const icon = el('img', 'vb-wheel-icon vb-weapon-art', el('span', 'vb-wheel-icon-frame', node));
  icon.alt = '';
  icon.decoding = 'async';
  icon.draggable = false;
  const name = el('div', 'vb-wheel-name', node);
  const ammo = ammoNode(node, 'vb-wheel-ammo');
  const foot = el('div', 'vb-wheel-foot', node);
  const key = el('span', 'vb-wheel-key', foot);
  el('span', 'vb-wheel-tag', foot).textContent = 'EQUIPPED';
  node.setAttribute('role', 'option');
  return { node, icon, name, ammo, key };
}

function patchItem(item, entry) {
  const { title } = displayName(entry.name);
  const key = !entry.key || entry.key === 'UNBOUND' ? '' : entry.key;
  patchIcon(item.icon, entry);
  setText(item.name, item.role ? entry.name : title);
  item.node.classList.toggle('is-long', title.length > 9);
  setText(item.key, key);
  item.key.classList.toggle('is-long', key.length > 4);
  patchAmmo(item.ammo, entry);
  const { node } = item;
  node.dataset.weaponId = entry.id;
  node.classList.toggle('is-current', !!entry.current);
  node.classList.toggle('is-locked', !entry.owned);
  node.classList.toggle('is-dry', !!entry.dry);
  node.classList.toggle('is-empty', !!entry.empty);
  node.setAttribute('aria-disabled', String(!entry.owned));
  node.setAttribute('aria-label', [item.role?.textContent, entry.name, entry.owned ? ammoText(entry) : 'locked',
    entry.current && 'equipped', key && `key ${key}`].filter(Boolean).join(', '));
}

function svg(tag, attributes, parent) {
  const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, value);
  parent.appendChild(node);
  return node;
}

function dial(parent) {
  const face = svg('svg', { viewBox: '-500 -500 1000 1000', 'aria-hidden': 'true', class: 'vb-wheel-dial' }, parent);
  const defs = svg('defs', {}, face);
  const gradients = {
    tile: ['#0c1015', '#14191f', '#23292f'],
    selected: ['#332008', '#694010', '#c07a1a'],
    lip: ['#434952', '#252b32', '#757e89'],
  };
  for (const [id, colors] of Object.entries(gradients)) {
    const gradient = svg('radialGradient', { id: 'vb-wheel-' + id, gradientUnits: 'userSpaceOnUse', cx: 0, cy: 0, r: 490 }, defs);
    colors.forEach((color, i) => svg('stop', { offset: [.5, .82, 1][i], 'stop-color': color }, gradient));
  }
  // Limit the amber highlight to the crown of the very wide one/two-item arcs.
  const crown = svg('linearGradient', { id: 'vb-wheel-crown', gradientUnits: 'userSpaceOnUse',
    x1: 0, y1: -490, x2: 0, y2: -45 }, defs);
  ['#ac6b16', '#382710', '#13171c'].forEach((color, i) =>
    svg('stop', { offset: [0, .35, 1][i], 'stop-color': color }, crown));
  return face;
}

function prompt(entry, source, model) {
  if (!entry?.owned) return source === 'touch' ? 'TAP CENTRE TO CANCEL' : 'ESC TO CANCEL';
  const verb = entry.deployable ? entry.ammo : 'EQUIP';
  const several = model.tray >= 0;
  if (source === 'touch') {
    if (!several || model.onCard) return `LIFT TO ${verb}`;
    return model.expanded === model.active ? 'TAP A CARD' : 'DRAG TO A CARD';
  }
  if (source === 'gamepad') return several ? 'D-PAD · RT EQUIP' : `RT TO ${verb}`;
  const key = bindingLabel('weaponWheel');
  if (source === 'toggle' || key === 'UNBOUND') return `CLICK TO ${verb}`;
  return `RELEASE ${key} TO ${verb}`;
}

/** All layout reads are confined to resize/open. Screen coordinates used
 * for hit tests and the pixels painted by the view share the same frame. */
export class WheelView {
  constructor(root) {
    this.root = root;
    root.setAttribute('role', 'dialog');
    root.setAttribute('aria-modal', 'true');
    root.setAttribute('aria-label', 'Weapon wheel');
    root.innerHTML = '';
    this.hide();
    this.ring = el('div', 'vb-wheel-ring', root);
    this.dial = dial(this.ring);
    this.sectors = el('div', 'vb-wheel-sectors', this.ring);
    this.sectors.setAttribute('role', 'listbox');
    this.sectors.setAttribute('aria-label', 'Loadout');
    const hub = this.hub = el('div', 'vb-wheel-hub', this.ring);
    hub.setAttribute('role', 'status');
    this.hubIcon = el('img', 'vb-wheel-hub-icon vb-weapon-art', hub);
    this.hubIcon.alt = '';
    this.hubIcon.draggable = false;
    this.hubName = el('div', 'vb-wheel-hub-name', hub);
    this.hubCode = el('div', 'vb-wheel-hub-code', hub);
    this.hubAmmo = ammoNode(hub, 'vb-wheel-hub-ammo');
    this.hubCls = el('div', 'vb-wheel-hub-cls', hub);
    this.hubHint = el('div', 'vb-wheel-hub-hint', hub);
    this.cursor = el('span', 'vb-wheel-cursor hidden', this.ring);
    this.tray = el('div', 'vb-wheel-tray hidden', root);
    this.tray.setAttribute('role', 'listbox');
    this.slots = [];
    this.cards = [];
    this.trayFrame = null;
    this.trayIndex = -1;
  }

  show() {
    this.root.classList.remove('hidden');
    this.root.classList.add('is-open');
    this.root.setAttribute('aria-hidden', 'false');
    this.root.style.display = 'block';
  }

  hide() {
    this.root.style.display = 'none';
    this.root.classList.add('hidden');
    this.root.classList.remove('is-open');
    this.root.setAttribute('aria-hidden', 'true');
  }

  resize(model) {
    const style = typeof getComputedStyle === 'function' ? getComputedStyle(this.root) : null;
    const edge = name => parseFloat(style?.['padding' + name]) || 0;
    const frame = this.frame = wheelFrame(window.innerWidth, window.innerHeight,
      { left: edge('Left'), right: edge('Right'), top: edge('Top'), bottom: edge('Bottom') }, model.grouped);
    this.root.style.setProperty('--vb-wheel-r', frame.radius + 'px');
    this.ring.style.left = frame.cx - frame.radius + 'px';
    this.ring.style.top = frame.cy - frame.radius + 'px';
    this.root.classList.toggle('is-compact', frame.radius < 228);
    this.root.classList.toggle('is-tiny', frame.radius < 165);
    model.anchor = null;
    this.positionTray(model);
  }

  build(count) {
    for (const item of this.slots) { item.node.remove(); item.tile.remove(); }
    this.slots = [];
    const { tile, edge } = sectorPaths(count);
    for (let i = 0; i < count; i++) {
      const group = svg('g', { class: 'vb-wheel-sector', transform: `rotate(${i * 360 / count})` }, this.dial);
      svg('path', { class: 'vb-wheel-fill', 'fill-rule': 'evenodd', d: tile }, group);
      svg('path', { class: 'vb-wheel-edge', d: edge, fill: 'none' }, group);
      const node = el('div', 'vb-wheel-slot', this.sectors);
      const angle = wheelAngleForSlot(i, count) * Math.PI / 180;
      node.style.left = (50 + 36.9 * Math.cos(angle)) + '%';
      node.style.top = (50 + 36.9 * Math.sin(angle)) + '%';
      const role = el('div', 'vb-wheel-role', node);
      const pips = el('div', 'vb-wheel-pips', node);
      this.slots.push({ ...itemContent(node), role, pips, tile: group });
    }
  }

  patchSlot(model, i) {
    const slot = this.slots[i];
    const { caption, members } = model.segments[i];
    const chosen = model.choices[i];
    setText(slot.role, caption);
    patchItem(slot, model.entries[chosen]);
    slot.node.dataset.members = members.map(m => model.entries[m].id).join(' ');
    const dots = members.length === 1 ? 0 : members.length;
    const { pips } = slot;
    while (pips.children.length > dots) pips.children[pips.children.length - 1].remove();
    while (pips.children.length < dots) el('i', '', pips);
    for (let j = 0; j < dots; j++) {
      const pip = pips.children[j];
      pip.classList.toggle('is-chosen', members[j] === chosen);
      pip.classList.toggle('is-current', !!model.entries[members[j]].current);
    }
    slot.tile.classList.toggle('is-current', members.includes(model.equipped));
  }

  render(model, source, refresh = false) {
    if (refresh) {
      this.root.classList.toggle('is-kit', model.kit);
      this.root.classList.toggle('is-grouped', model.grouped);
      this.root.classList.toggle('is-few', model.segments.length <= 4);
      this.root.classList.toggle('is-sparse', model.segments.length <= 2);
      this.root.classList.toggle('is-single', model.segments.length === 1);
      if (this.slots.length !== model.segments.length) this.build(model.segments.length);
      this.slots.forEach((_, i) => this.patchSlot(model, i));
    } else if (model.active >= 0 && this.slots[model.active].node.dataset.weaponId !== model.entries[model.selected]?.id) {
      this.patchSlot(model, model.active);
    }
    this.slots.forEach(({ tile, node }, i) => {
      const active = model.active === i;
      tile.classList.toggle('is-hl', active);
      node.classList.toggle('is-hl', active);
      if (node.getAttribute('aria-selected') !== String(active)) node.setAttribute('aria-selected', String(active));
    });
    if (refresh || this.trayIndex !== model.tray) this.patchTray(model);
    for (const card of this.cards) {
      const active = card.index === model.selected;
      card.node.classList.toggle('is-hl', active);
      if (card.node.getAttribute('aria-selected') !== String(active)) card.node.setAttribute('aria-selected', String(active));
    }
    this.renderHub(model, source);
  }

  patchTray(model) {
    const segment = model.segments[model.tray];
    this.trayIndex = model.tray;
    this.tray.classList.toggle('hidden', !segment);
    if (segment) {
      this.tray.setAttribute('aria-label', segment.caption || 'Category');
      while (this.cards.length > segment.members.length) this.cards.pop().node.remove();
      segment.members.forEach((index, i) => {
        if (!this.cards[i]) this.cards.push(itemContent(el('div', 'vb-wheel-card', this.tray)));
        this.cards[i].index = index;
        patchItem(this.cards[i], model.entries[index]);
      });
    }
    this.positionTray(model);
  }

  positionTray(model) {
    const box = this.trayFrame = model.cards(this.frame);
    if (!box) return;
    this.tray.style.left = box.x + 'px';
    this.tray.style.top = box.y + 'px';
    this.tray.style.setProperty('--card-w', box.cardW + 'px');
    this.tray.style.setProperty('--card-h', box.cardH + 'px');
    this.tray.style.gap = box.spacing + 'px';
    this.tray.classList.toggle('is-row', !box.vertical);
  }

  renderHub(model, source) {
    const idle = model.selected < 0;
    const entry = model.entries[idle ? model.equipped : model.selected];
    const { title, code } = displayName(entry?.name);
    const touch = source === 'touch';
    this.root.classList.toggle('is-touch', touch);
    this.root.classList.toggle('is-gamepad', source === 'gamepad');
    this.hub.classList.toggle('is-idle', idle);
    this.hub.classList.toggle('is-empty', !!entry?.empty);
    this.hub.classList.toggle('is-long', title.length > 9);
    this.hub.classList.toggle('is-wide', title.length > 13);
    patchIcon(this.hubIcon, entry);
    setText(this.hubName, title || 'SELECT');
    setText(this.hubCode, code);
    patchAmmo(this.hubAmmo, entry);
    setText(this.hubCls, !entry ? '' : !entry.owned ? 'LOCKED' : entry.empty ? 'NO AMMO'
      : idle ? 'EQUIPPED' : entry.cls || entry.role || '');
    this.hub.classList.toggle('has-long-caption', this.hubCls.textContent.length > 35);
    const idleText = touch ? 'TAP OR DRAG' : source === 'gamepad' ? 'AIM TO SELECT' : 'MOVE TO SELECT';
    setText(this.hubHint, idle ? idleText : prompt(entry, source, model));
  }

  moveCursor(model, visible) {
    const length = Math.hypot(model.x, model.y);
    this.cursor.classList.toggle('hidden', !visible || length === 0 || this.root.classList.contains('is-touch'));
    if (!visible || !length) return;
    const scale = this.frame.radius * (length > 1 ? 1 : .47 / length);
    this.cursor.style.transform = `translate(${model.x * scale}px, ${model.y * scale}px)`;
  }
}
