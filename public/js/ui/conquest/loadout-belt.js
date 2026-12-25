/**
 * The Invasion loadout on the deploy screen (design docs/design/nine/loadout-b, docs/design/invasion/explain/deploy-a):
 * one belt of seven places, first thing on the screen, each with a line on what the piece in it does. A place opens a
 * list under it. Three loadouts are kept in
 * this browser; every pick is saved in the one that is up. The rules live in shared/invasion/loadout.js, the
 * server checks and issues what is sent; prices and the calls of the others come from its state.
 *
 * Mouse and touch: click a place, click a piece. Keyboard Q / E and pad LT / RT walk the places, the arrows and
 * LB / RB step the pieces of that place (locked ones are skipped), 1 to 3 and pad X change the loadout.
 */
import { KITS } from '../../../../shared/conquest-contract.js';
import {
  CALL_IDS, DEFAULT_LOADOUTS, LOADOUT_GEAR, LOADOUT_GRENADES, LOADOUT_PRIMARIES, LOADOUT_SLOTS,
  gearOf, normalizeLoadout, unpackCalls,
} from '../../../../shared/invasion/loadout.js';
import { SUPPORT_CALLS } from '../../../../shared/invasion/rules.js';
import { WEAPONS } from '../../../../shared/combatmath.js';
import { iconFor } from '../../invasion/build/icons.js';
import { DEPLOYABLE_ART, GRENADE_HUD_ICONS, WEAPON_CLASSES, el, loadPref, savePref, weaponImagePath } from '../hud-support.js';
import { svgIcon } from './icons.js';

const PREF = 'vb-invasion-loadouts';
const GRENADES = Object.freeze({
  frag: ['FRAG', 'TIMED FUSE · CAN BE COOKED'],
  pulse: ['PULSE', 'BURSTS ON IMPACT · THROWS LIGHT MACHINES'],
  molotov: ['MOLOTOV', 'LEAVES A FIRE ON THE GROUND'],
  limpet: ['CLAYMORE', 'STICKS TO A WALL · GOES OFF WHEN ITS LASER IS CROSSED'],
  atmine: ['AT MINE', 'LIES IN THE ROAD · WAITS FOR SOMETHING HEAVY'],
  smoke: ['SMOKE', 'NOBODY SEES THROUGH IT, NOT EVEN YOU'],
});
const CALLS = Object.freeze({
  airstrike: 'A ROW OF BOMBS ALONG A LINE YOU DRAW',
  lance: 'ONE BEAM FROM ORBIT, STRAIGHT DOWN',
  resupply: 'A CRATE THAT FILLS EVERY BELT',
  sentry: 'A GUN THAT LANDS AND SHOOTS BY ITSELF',
  napalm: 'A STRIP OF FIRE THAT STAYS',
  emp: 'MACHINES STAND STILL FOR A WHILE',
  bell: 'A BELL FROM THE SKY · COVER AFTERWARDS',
  freight: 'A TRAIN ALONG A LINE YOU DRAW · MAY BE LATE',
  decoys: 'RUBBER SOLDIERS THAT DRAW THE FIRE',
  hornets: 'DRONES THAT GO FOR THE FLYERS FIRST',
});
/** Gear without an item of its own wears the emblem of its class. */
const EMBLEM = Object.freeze({ adrenaline: 'assault', firesuit: 'pyro', ordnance: 'grenadier' });
const gearArt = id => DEPLOYABLE_ART[id] ?? GRENADE_HUD_ICONS[id] ?? (WEAPONS[id] ? weaponImagePath(id) : null);

const num = value => Math.round(value).toLocaleString('en-US');

/** Names of what a level opened, for the kits the server announced: 'F-4 FIRESTORM', 'FIRE SUIT'. */
export function newPieces(kits = []) {
  const levels = new Set(kits.map(id => KITS[id]?.unlockLevel).filter(level => level > 1));
  return [...LOADOUT_PRIMARIES, ...LOADOUT_GEAR].filter(item => levels.has(item.level)).map(item => ({ id: item.id, name: item.name ?? WEAPONS[item.id].name }));
}

/**
 * The seven places with their lists: `[{id, label, value, items: [{id, name, hint, about (hint without prices), note, unlocked, lockText, isNew, selected, image | icon | emblem}]}]`.
 * `invasion` is the server's state (prices, belts), `players` names the others, `fresh` holds the ids of new pieces.
 */
export function beltModel({ loadout, level = 1, invasion = null, players = [], selfId = null, fresh = new Set() }) {
  const place = (id, label, value, items) => ({ id, label, value, items: items.map(item => ({ unlocked: level >= (item.level ?? 1),
    lockText: `LV ${item.level ?? 1}`, isNew: fresh.has(item.id), selected: item.id === value, note: '', ...item })) });
  const names = new Map(players.map(p => [String(p.id), String(p.name || 'MATE').toUpperCase()]));
  const carried = {};
  for (const [id, row] of Object.entries(invasion?.belts ?? {})) {
    if (id === String(selfId) || !names.has(id)) continue;
    for (const call of unpackCalls(row) ?? []) (carried[call] ??= []).push(names.get(id));
  }
  const calls = CALL_IDS.map(id => {
    const rule = SUPPORT_CALLS[id], who = carried[id] ?? [];
    return { id, name: rule.name, icon: id, cost: invasion?.calls?.[id]?.cost ?? rule.cost, about: CALLS[id],
      hint: `${CALLS[id]} · ${num(invasion?.calls?.[id]?.cost ?? rule.cost)} SUPPLY · ${rule.cooldownMs / 1000} S`,
      note: who.length > 2 ? `${who[0]} +${who.length - 1}` : who.join(', ') };
  });
  return [
    place('primary', 'PRIMARY', loadout.primary, LOADOUT_PRIMARIES.map(({ id, level: at }) => ({ id, level: at, name: WEAPONS[id].name, hint: WEAPON_CLASSES[id] ?? '', image: weaponImagePath(id) }))),
    place('grenade', 'GRENADES', loadout.grenade, LOADOUT_GRENADES.map(({ id, count }) => ({ id, name: `${count}× ${GRENADES[id][0]}`, hint: GRENADES[id][1], image: GRENADE_HUD_ICONS[id] }))),
    place('gear', 'GEAR', loadout.gear, LOADOUT_GEAR.map(({ id, level: at, name, hint }) => ({ id, level: at, name, hint, ...(EMBLEM[id] ? { emblem: EMBLEM[id] } : { image: gearArt(id) }) }))),
    ...loadout.calls.map((id, i) => place(`call${i}`, `CALL ${i + 1}`, id, calls)),
  ];
}

/** `loadout` with `piece` in `place`; a call that is already on the belt trades places. */
export function withPiece(loadout, place, piece) {
  if (!place.startsWith('call')) return { ...loadout, [place]: piece };
  const calls = loadout.calls.slice(), at = Number(place.slice(4)), other = calls.indexOf(piece);
  if (other >= 0) calls[other] = calls[at];
  calls[at] = piece;
  return { ...loadout, calls };
}

export class LoadoutBelt {
  /** `onChange()` after a pick, `onFocus()` when only the view changed. */
  constructor({ onChange = () => {}, onFocus = () => {} } = {}) {
    this.onChange = onChange;
    this.onFocus = onFocus;
    let stored = null;
    try { stored = JSON.parse(loadPref(PREF, 'null')); } catch { /* start with the defaults */ }
    this.slots = Array.from({ length: LOADOUT_SLOTS }, (_, i) => normalizeLoadout(stored?.slots?.[i], Infinity, DEFAULT_LOADOUTS[i]));
    this.active = Number.isInteger(stored?.active) && stored.active >= 0 && stored.active < LOADOUT_SLOTS ? stored.active : 0;
    this.level = 1;
    /** Place whose list is open, the place keys and pad work on, and the piece under the pointer. */
    this.open = null;
    this.focus = null;
    this.hover = null;
    this.fresh = new Set();
    this.places = [];
  }

  /** The loadout that is up, with everything above the player's level replaced. */
  get loadout() { return normalizeLoadout(this.slots[this.active], this.level, DEFAULT_LOADOUTS[this.active]); }
  get gear() { return gearOf(this.loadout.gear); }

  /** What the deploy message carries: the gear as kit and gadget, the rest as `loadout`. */
  choice() {
    const { primary, grenade, calls } = this.loadout, { kit, gadget } = this.gear;
    return { kit, gadget, loadout: { primary, grenade, calls } };
  }

  reset() { this.open = null; this.focus = null; this.hover = null; }
  signature() { return JSON.stringify([this.active, this.open, this.focus, this.places.map(p => [p.value, p.items.map(i => [i.unlocked, i.isNew, i.note, i.cost])])]); }

  update({ level, invasion, players, selfId }) {
    this.level = level;
    this.places = beltModel({ loadout: this.loadout, level, invasion, players, selfId, fresh: this.fresh });
  }

  save() { savePref(PREF, JSON.stringify({ active: this.active, slots: this.slots })); }

  use(index) {
    if (index === this.active || !this.slots[index]) return false;
    this.active = index;
    this.reset();
    this.save();
    this.onChange();
    return true;
  }

  pick(place, piece) {
    this.slots[this.active] = withPiece(this.loadout, place, piece);
    this.fresh.delete(piece);
    this.save();
    this.onChange();
  }

  toggle(place) {
    this.open = this.open === place ? null : place;
    this.focus = place;
    this.hover = null;
    this.onFocus();
  }

  close() {
    if (!this.open) return false;
    this.reset();
    this.onFocus();
    return true;
  }

  /** Keys and pad: the next place, with its list open. */
  stepPlace(delta) {
    const at = this.places.findIndex(p => p.id === this.focus), n = this.places.length;
    this.open = this.focus = this.places[at < 0 ? (delta > 0 ? 0 : n - 1) : (at + delta + n) % n].id;
    this.hover = null;
    this.onFocus();
    return true;
  }

  /** Keys and pad: the next open piece of the place in focus (the first press only shows where you are). */
  stepPiece(delta) {
    const place = this.places.find(p => p.id === this.focus);
    if (!place) return this.stepPlace(1);
    this.open = place.id;
    const items = place.items.filter(item => item.unlocked), at = items.findIndex(item => item.selected);
    this.pick(place.id, items[(at + delta + items.length) % items.length].id);
    return true;
  }

  /** The line over the belt: the piece under the pointer, else the one in the open place, else what to do here. */
  infoText() {
    const place = this.places.find(p => p.id === (this.open ?? this.hover?.place));
    if (!place) return `${globalThis.document?.documentElement?.classList?.contains('vb-touch-mode') ? 'TAP' : 'CLICK'} A PLACE TO CHANGE IT`;
    const item = place?.items.find(i => i.id === this.hover?.piece) ?? place?.items.find(i => i.selected);
    if (!item) return '';
    return `${item.name}${item.unlocked ? '' : ` · UNLOCKS AT ${item.lockText}`} — ${item.hint}`;
  }

  /** The three kept loadouts, for the head of the strip. */
  renderSaves(parent) {
    const saves = el('div', 'cq-belt-saves', parent);
    saves.setAttribute('role', 'radiogroup');
    saves.setAttribute('aria-label', 'Saved loadouts');
    el('span', '', saves).textContent = 'SAVED';
    this.slots.forEach((_, i) => {
      const b = el('button', 'cq-belt-save', saves);
      b.type = 'button';
      b.textContent = String(i + 1);
      b.setAttribute('role', 'radio');
      b.setAttribute('aria-checked', String(i === this.active));
      b.setAttribute('aria-label', `Loadout ${i + 1}`);
      b.addEventListener('click', () => this.use(i));
    });
    return saves;
  }

  render(parent) {
    const root = el('div', 'cq-belt', parent);
    for (const place of this.places) {
      const item = place.items.find(i => i.selected);
      const cell = el('div', 'cq-belt-cell', root);
      cell.dataset.place = place.id;
      const b = el('button', 'cq-belt-place', cell);
      b.type = 'button';
      b.setAttribute('aria-haspopup', 'listbox');
      b.setAttribute('aria-expanded', String(this.open === place.id));
      b.setAttribute('aria-label', `${place.label}: ${item.name}`);
      b.classList.toggle('is-open', this.open === place.id);
      el('span', 'cq-belt-label', b).textContent = place.label;
      this._art(b, item);
      el('b', 'cq-belt-name', b).textContent = item.name;
      el('span', 'cq-belt-about', b).textContent = item.about ?? item.hint;
      if (item.cost) { const cost = el('small', 'cq-belt-cost', b); cost.textContent = num(item.cost); el('i', '', cost).textContent = ' SUPPLY'; }
      if (place.items.some(i => i.isNew)) el('span', 'cq-kit-new', b).textContent = 'NEW';
      b.addEventListener('click', () => this.toggle(place.id));
      this._hoverable(b, place.id, item.id);
      if (this.open === place.id) this._list(cell, place);
    }
    return root;
  }

  _list(cell, place) {
    const list = el('div', 'cq-belt-list', cell);
    list.setAttribute('role', 'listbox');
    list.setAttribute('aria-label', place.label);
    list.dataset.kind = place.id.startsWith('call') ? 'call' : place.id;
    for (const item of place.items) {
      const b = el('button', 'cq-belt-item', list);
      b.type = 'button';
      b.dataset.id = item.id;
      b.setAttribute('role', 'option');
      b.setAttribute('aria-selected', String(item.selected));
      b.setAttribute('aria-disabled', String(!item.unlocked));
      b.classList.toggle('is-locked', !item.unlocked);
      this._art(b, item);
      const text = el('span', 'cq-belt-text', b);
      el('b', '', text).textContent = item.name;
      const small = item.unlocked ? item.note || (item.cost ? num(item.cost) : '') : item.lockText;
      if (small) el('small', item.unlocked && item.note ? 'is-carried' : '', text).textContent = small;
      if (item.isNew) el('span', 'cq-kit-new', b).textContent = 'NEW';
      this._hoverable(b, place.id, item.id);
      b.addEventListener('click', () => {
        if (!item.unlocked) { this.hover = { place: place.id, piece: item.id }; this.onFocus(); return; }
        this.open = null;
        this.focus = place.id;
        this.hover = null;
        this.pick(place.id, item.id);
      });
    }
  }

  _hoverable(node, place, piece) {
    const set = value => { this.hover = value; this.onFocus(true); };
    for (const type of ['pointerenter', 'focus']) node.addEventListener(type, () => set({ place, piece }));
    for (const type of ['pointerleave', 'blur']) node.addEventListener(type, () => set(null));
  }

  _art(parent, item) {
    if (item.image) {
      const img = el('img', 'cq-belt-art', parent);
      img.src = item.image;
      img.alt = '';
      return;
    }
    const art = el('span', 'cq-belt-art', parent);
    if (item.icon) art.innerHTML = iconFor(item.icon);
    else { const svg = svgIcon(globalThis.document, item.emblem, ''); if (svg) art.appendChild(svg); }
  }
}
