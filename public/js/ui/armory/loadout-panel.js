// LOADOUT: every equippable slot, what is in it, who sees it, and its options.
import { LOADOUT_SLOTS, PROGRESSION_TREE, treeNode } from '../../../../shared/career.js';
import { COSMETIC_AUDIO, cosmeticVolume } from '../cosmetic-preview.js';
import { weaponImagePath } from '../hud-support.js';
import { format, loadoutModel, slotOptions, slotOf, tileState, weaponName } from './armory-model.js';
import { art, bar, button, glyph, node, standardItem } from './inspector.js';
import { focusKey, restoreFocus, rovingKeys, rovingSync } from './focus-nav.js';

const GROUPS = [['operator', 'OPERATOR'], ['hud', 'HUD']];
const target = (slot, id) => id === 'standard' ? { standard: true, slot } : id;
const optionSelector = '.vb-armory-option';

export class LoadoutPanel {
  constructor(panel, host) {
    this.panel = panel;
    this.host = host;
    this.slot = LOADOUT_SLOTS[0].id;
    this.readyOnly = false;
    this.query = '';
    this.expanded = new Map();
    this.root = node('div', panel, '', 'vb-armory-loadout');
    this.root.dataset.view = 'slots';
    this.rail = node('nav', this.root, '', 'vb-armory-slots');
    this.rail.setAttribute('aria-label', 'Loadout slots');
    this.options = node('div', this.root, '', 'vb-armory-options');
    rovingKeys(this.rail, '.vb-armory-slot, .vb-armory-weapon-row', { orientation: 'vertical' });
    rovingKeys(this.options, optionSelector);
    // Previews follow hover and focus; leaving the option lists reverts to the pinned target.
    this.options.addEventListener('pointerover', event => {
      const option = event.target.closest?.(optionSelector);
      if (option && !option.contains(event.relatedTarget)) host.inspector.preview(target(this.slot, option.dataset.option));
    });
    this.options.addEventListener('focusin', event => {
      const option = event.target.closest?.(optionSelector);
      if (option) host.inspector.preview(target(this.slot, option.dataset.option));
    });
    this.options.addEventListener('pointerleave', () => host.inspector.revert());
    this.options.addEventListener('focusout', event => {
      if (!event.relatedTarget || !this.options.contains(event.relatedTarget)) host.inspector.revert();
    });
    // Close the sheet before leaving the mobile options view.
    this.root.addEventListener('keydown', event => {
      if (event.key === 'Escape' && this.root.dataset.view === 'options' && this.host.mobile) {
        event.preventDefault();
        if (this.host.inspector.root?.dataset.sheet === 'open') this.host.inspector.setSheet(false);
        else this.back();
      }
    });
  }

  get profile() { return this.host.profile; }

  /** The pinned inspector target for a slot: what it has equipped now. */
  equippedTarget(slotId = this.slot) {
    const equipped = this.profile?.equipped?.[slotId] || slotOf(slotId)?.standard || 'standard';
    return target(slotId, equipped);
  }

  selectSlot(slotId, { focusOptions = false } = {}) {
    if (!slotOf(slotId)) return;
    this.slot = slotId;
    this.query = '';
    this.readyOnly = false;
    this.matchingId = null;
    if (this.host.mobile) {
      if (this.root.dataset.view === 'slots') this.railScroll = this.panel.scrollTop;
      this.root.dataset.view = 'options';
    }
    this.render();
    this.options.scrollTop = 0;
    // The pushed options view starts at its heading, not at the slot list's offset.
    if (this.host.mobile) this.panel.scrollTop = 0;
    this.host.inspector.inspect(this.equippedTarget(), { pin: true, acknowledge: false });
    if (this.host.mobile) this.options.querySelector('.vb-armory-back')?.focus({ preventScroll: true });
    else if (focusOptions) rovingSync(this.options, optionSelector)?.focus();
  }

  /** An intentional link opens the exact card, including a folded mastery group. */
  reveal(id) {
    const item = treeNode(id);
    if (!this.profile || !slotOf(item?.kind) || !slotOptions(this.profile, item.kind).some(option => option.id === id)) return false;
    if (item.branch === 'mastery') this.expanded.set(item.kind, true);
    this.selectSlot(item.kind);
    const card = this.options.querySelector(`[data-option="${id}"]`);
    if (!this.host.mobile) this.rail.querySelector('[aria-current=true]')?.scrollIntoView?.({ block: 'nearest' });
    if (item.collection && slotOf(item.kind).group === 'operator') this.selectSet(id);
    rovingSync(this.options, optionSelector, card);
    card.focus({ preventScroll: true });
    card.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
    this.host.inspector.inspect(id, { pin: true, reveal: true });
    return true;
  }

  back() {
    if (this.host.mobile) this.host.inspector.setSheet(false);
    this.root.dataset.view = 'slots';
    this.panel.scrollTop = this.railScroll || 0;
    this.host.inspector.inspect(this.equippedTarget(), { pin: true, acknowledge: false });
    restoreFocus(this.rail, `slot:${this.slot}`);
  }

  render() {
    const profile = this.profile;
    if (!profile) return;
    const key = focusKey(this.root), railTop = this.rail.scrollTop, optionsTop = this.options.scrollTop;
    this.renderRail(profile);
    this.renderOptions(profile);
    this.rail.scrollTop = railTop;
    this.options.scrollTop = optionsTop;
    restoreFocus(this.root, key);
  }

  renderRail(profile) {
    const model = loadoutModel(profile, id => this.host.isNew(id));
    this.rail.replaceChildren();
    for (const [group, label] of GROUPS) {
      node('h4', this.rail, label, 'vb-armory-rail-heading');
      const list = node('ul', this.rail, '', 'vb-armory-slot-list');
      for (const slot of model.slots.filter(entry => entry.group === group)) {
        const item = node('li', list);
        const control = button(item, '', 'vb-armory-slot', () => this.selectSlot(slot.id));
        control.dataset.slot = slot.id;
        control.dataset.focusKey = `slot:${slot.id}`;
        if (slot.id === this.slot) control.setAttribute('aria-current', 'true');
        art(control, slot.equipped === 'standard' ? standardItem(slot.id) : treeNode(slot.equipped), 'thumb');
        const copy = node('span', control, '', 'vb-armory-slot-copy');
        node('span', copy, slot.label, 'vb-armory-slot-label');
        node('strong', copy, slot.equippedName, 'vb-armory-slot-name');
        const count = node('span', control, `${slot.unlocked}/${slot.total}`, 'vb-armory-slot-count');
        node('span', count, ' unlocked', 'vb-sr');
        if (slot.isNew) {
          control.dataset.hasNew = 'true';
          const dot = node('span', control, '', 'vb-new-dot');
          node('span', dot, 'New unlocks', 'vb-sr');
        }
      }
    }
    node('h4', this.rail, 'WEAPONS', 'vb-armory-rail-heading');
    const list = node('ul', this.rail, '', 'vb-armory-slot-list vb-armory-weapon-list');
    for (const weapon of model.weapons) {
      const item = node('li', list);
      const control = button(item, '', 'vb-armory-weapon-row', () => this.host.open({ tab: 'weapons', weapon: weapon.weapon }));
      control.dataset.weaponRow = weapon.weapon;
      control.dataset.focusKey = `weapon:${weapon.weapon}`;
      control.title = weapon.summary;
      const icon = node('img', control, '', 'vb-armory-weapon-icon');
      icon.src = weaponImagePath(weapon.weapon);
      icon.alt = '';
      icon.decoding = 'async';
      icon.loading = 'lazy';
      const copy = node('span', control, '', 'vb-armory-slot-copy');
      node('strong', copy, weapon.name, 'vb-armory-slot-name');
      node('span', copy, weapon.summary, 'vb-armory-weapon-summary');
      node('span', control, '›', 'vb-armory-drill').setAttribute('aria-hidden', 'true');
    }
    rovingSync(this.rail, '.vb-armory-slot, .vb-armory-weapon-row');
  }

  renderOptions(profile) {
    const slot = slotOf(this.slot);
    this.options.replaceChildren();
    this.options.dataset.kind = slot.id;
    this.search = this.masteryGroup = this.noMatches = null;
    this.filterButtons = [];
    const back = button(this.options, '← ALL SLOTS', 'vb-armory-back', () => this.back());
    back.dataset.focusKey = 'loadout-back';
    const heading = node('h3', this.options, slot.label, 'vb-armory-options-title');
    heading.id = 'armory-options-title';
    const audience = node('p', this.options, '', 'vb-armory-audience');
    node('span', audience, 'WHO SEES IT: ', 'vb-sr');
    node('span', audience, slot.audience);
    const options = slotOptions(profile, slot.id);
    const career = options.filter(option => option.group === 'career');
    const mastery = options.filter(option => option.group === 'mastery');
    if (options.length > 4) this.filters(options);
    const grid = this.grid(this.options, career);
    grid.setAttribute('aria-labelledby', 'armory-options-title');
    if (mastery.length) {
      const details = this.masteryGroup = node('details', this.options, '', 'vb-armory-mastery-options');
      const owned = mastery.filter(option => option.owned).length;
      this.masteryDefault = owned > 0;
      const summary = node('summary', details, `MASTERY · ${owned} / ${mastery.length} UNLOCKED`);
      summary.dataset.focusKey = `mastery:${slot.id}`;
      // Programmatic expansion for a search should not change the user's preference.
      summary.addEventListener('click', () => this.expanded.set(slot.id, !details.open));
      details.addEventListener('toggle', () => rovingSync(this.options, optionSelector));
      const weapons = [...new Set(mastery.map(option => option.weapon))];
      const groups = node('div', details, '', 'vb-armory-subgroups');
      for (const weapon of weapons) {
        const group = node('div', groups, '', 'vb-armory-subgroup');
        const title = node('h4', group, weapon ? weaponName(weapon) : 'ARSENAL');
        title.id = `armory-options-${this.slot}-${weapon || 'arsenal'}`;
        this.grid(group, mastery.filter(option => option.weapon === weapon)).setAttribute('aria-labelledby', title.id);
      }
    }
    if (slot.id === 'sound') this.cueVolume(this.options);
    if (slot.group === 'operator') this.matchingSet(career);
    this.applyFilters();
  }

  filters(options) {
    const filters = node('div', this.options, '', 'vb-loadout-filters');
    filters.setAttribute('role', 'group');
    filters.setAttribute('aria-label', 'Filter options');
    const ready = options.filter(option => option.owned).length;
    for (const [label, readyOnly] of [['ALL', false], [`READY (${ready})`, true]]) {
      const control = button(filters, label, 'vb-loadout-filter', () => {
        this.readyOnly = readyOnly;
        this.applyFilters(true);
      });
      control.dataset.focusKey = `filter:${readyOnly ? 'ready' : 'all'}`;
      this.filterButtons.push(control);
    }
    if (options.length > 16) {
      this.search = node('input', filters, '', 'vb-loadout-search');
      this.search.dataset.focusKey = 'loadout-search';
      this.search.type = 'search';
      this.search.value = this.query;
      this.search.placeholder = 'Name or weapon';
      this.search.setAttribute('aria-label', 'Find by name or weapon');
      this.search.addEventListener('input', () => {
        this.query = this.search.value;
        this.applyFilters(true);
      });
      this.search.addEventListener('keydown', event => {
        if (event.key === 'Escape' && this.search.value) event.stopPropagation();
      });
    }
    this.noMatches = node('div', this.options, '', 'vb-loadout-no-match');
    node('span', this.noMatches, 'No matching options.').setAttribute('role', 'status');
    button(this.noMatches, 'SHOW ALL', 'vb-armory-link', () => {
      this.readyOnly = false;
      this.query = '';
      if (this.search) this.search.value = '';
      this.applyFilters();
      (this.search || this.filterButtons[0]).focus();
    });
  }

  applyFilters(userChange = false) {
    const query = this.query.toLowerCase().trim();
    this.filterButtons.forEach((control, index) => control.setAttribute('aria-pressed', String(this.readyOnly === (index === 1))));
    let matches = 0;
    for (const grid of this.options.querySelectorAll('.vb-armory-grid')) {
      let any = false;
      for (const card of grid.querySelectorAll(optionSelector)) {
        card.hidden = (this.readyOnly && !card.ready) || !card.keywords.includes(query);
        if (!card.hidden) { any = true; matches++; }
      }
      grid.hidden = !any;
      const group = grid.closest('.vb-armory-subgroup');
      if (group) group.hidden = !any;
    }
    if (this.masteryGroup) {
      this.masteryGroup.hidden = ![...this.masteryGroup.querySelectorAll('.vb-armory-subgroup')].some(group => !group.hidden);
      this.masteryGroup.open = !!query || this.readyOnly || (this.expanded.get(this.slot) ?? this.masteryDefault);
    }
    if (this.noMatches) this.noMatches.hidden = matches > 0;
    rovingSync(this.options, optionSelector);
    if (userChange) {
      const pinned = this.host.inspector.pinned?.id;
      if (pinned && this.options.querySelector(`[data-option="${pinned}"]`)?.hidden) {
        this.host.inspector.inspect(this.equippedTarget(), { pin: true, acknowledge: false });
      }
    }
  }

  /** Match an operator piece with its actual set, including rewards in other slots. */
  selectSet(id) {
    this.matchingId = id;
    this.options.querySelector('.vb-loadout-set')?.remove();
    this.matchingSet(slotOptions(this.profile, this.slot));
  }

  matchingSet(options) {
    const sets = options.filter(option => option.item?.collection)
      .map(option => ({ option, items: PROGRESSION_TREE.filter(item => item.collection === option.item.collection) }))
      .filter(set => set.items.length > 1);
    const set = sets.find(({ option }) => option.id === this.matchingId)
      || sets.find(({ option }) => option.state === 'equipped') || sets.find(({ option }) => !option.owned) || sets[0];
    if (!set) return;
    const entries = set.items.map(item => tileState(this.profile, item.id)).sort((a, b) => a.item.level - b.item.level);
    const unlocked = entries.filter(entry => entry.owned).length;
    const wrap = node('section', this.options, '', 'vb-loadout-set');
    const header = node('div', wrap, '', 'vb-loadout-set-heading');
    node('h4', header, `${set.option.item.collection} set`);
    node('span', header, `${unlocked} / ${entries.length} UNLOCKED`);
    bar(wrap, unlocked, entries.length, `${unlocked} of ${entries.length} unlocked`);
    for (const entry of entries) {
      const item = entry.item;
      const row = button(wrap, '', 'vb-loadout-set-row', () => this.host.jumpTo(item.id));
      row.dataset.focusKey = `set:${item.id}`;
      row.dataset.state = entry.state;
      art(row, item, 'thumb');
      const copy = node('span', row, '', 'vb-loadout-set-copy');
      node('span', copy, slotOf(item.kind)?.label || `${weaponName(item.weapon)} SKIN`);
      node('strong', copy, item.name);
      const next = entry.state === 'next' && entry.xpToGo > 0;
      node('span', row, next ? `${format(entry.xpToGo)} XP LEFT` : entry.chip || 'UNLOCKED', 'vb-loadout-set-state');
      node('span', row, '›', 'vb-armory-drill').setAttribute('aria-hidden', 'true');
    }
  }

  grid(parent, options) {
    const grid = node('div', parent, '', 'vb-armory-grid');
    grid.setAttribute('role', 'listbox');
    for (const option of options) {
      const control = button(grid, '', 'vb-armory-option', () => this.activate(option.id, control));
      control.setAttribute('role', 'option');
      control.dataset.option = option.id;
      control.dataset.state = option.state;
      control.dataset.focusKey = `option:${this.slot}:${option.id}`;
      control.ready = option.owned;
      control.keywords = `${option.item?.name || 'Standard'} ${weaponName(option.weapon)} ${option.item?.collection || ''} ${option.item?.arsenal ? 'arsenal' : ''}`.toLowerCase();
      control.setAttribute('aria-selected', String(option.state === 'equipped'));
      const item = option.item || standardItem(this.slot);
      const picture = art(control, item, this.slot === 'characterSkin' ? 'card' : 'thumb', 'vb-armory-option-art');
      if (this.slot === 'title' && option.weapon && !item.retired) {
        const icon = node('img', picture, '', 'vb-loadout-mastery-icon');
        icon.src = weaponImagePath(option.weapon);
        icon.alt = '';
        icon.decoding = 'async';
        icon.loading = 'lazy';
        icon.addEventListener('error', () => icon.remove(), { once: true });
      }
      node('span', control, option.item ? option.item.name : 'Standard', 'vb-armory-option-name');
      const chip = node('span', control, '', 'vb-armory-chip');
      const fresh = option.owned && option.item && this.host.isNew(option.id);
      const owned = () => { chip.replaceChildren(); node('span', chip, 'UNLOCKED'); };
      if (fresh) control.dataset.new = option.id;
      if (option.state === 'equipped') { glyph(chip, 'equipped'); node('span', chip, 'EQUIPPED'); }
      else if (fresh) { glyph(chip, 'new'); node('span', chip, 'NEW', 'vb-new-chip'); control.onSeen = owned; }
      else if (option.state === 'owned') owned();
      else { glyph(chip, 'locked'); node('span', chip, option.chip || 'LOCKED'); }
    }
    return grid;
  }

  /** Owned options equip; locked ones only inspect and say what they need. */
  activate(id, control) {
    const option = slotOptions(this.profile, this.slot).find(entry => entry.id === id);
    if (!option) return;
    const pinned = target(this.slot, id);
    this.host.inspector.inspect(pinned, { pin: true, reveal: true });
    if (slotOf(this.slot).group === 'operator') this.selectSet(id);
    if (option.state === 'equipped' || !option.owned) return;
    this.host.equip(pinned, { control });
  }

  /** Per-cue volume, same keys and event as the in-match cosmetic audio. */
  cueVolume(parent) {
    const details = node('details', parent, '', 'vb-armory-cue-volume');
    details.open = this.cueOpen === true;
    details.addEventListener('toggle', () => { this.cueOpen = details.open; });
    node('summary', details, 'CUE VOLUME');
    node('p', details, 'Set each cue separately. Zero mutes that cue, including previews.');
    for (const [cue, setting] of Object.entries(COSMETIC_AUDIO)) {
      const row = node('div', details, '', 'vb-armory-cue');
      const label = node('label', row, setting.label);
      label.htmlFor = `armory-volume-${cue}`;
      const slider = node('input', row);
      slider.id = label.htmlFor;
      slider.dataset.focusKey = `cue:${cue}`;
      slider.type = 'range'; slider.min = '0'; slider.max = '100'; slider.step = '1';
      slider.value = String(Math.round(cosmeticVolume(cue) * 100));
      const output = node('output', row);
      output.htmlFor = slider.id;
      const mute = button(row, 'MUTE', 'vb-btn vb-armory-mute');
      mute.setAttribute('aria-label', `Mute ${setting.label.toLowerCase()}`);
      let lastVolume = Number(slider.value) || setting.defaultVolume * 100;
      const update = (save = false) => {
        const value = Number(slider.value);
        if (value > 0) lastVolume = value;
        output.value = output.textContent = value === 0 ? 'MUTED' : `${value}%`;
        slider.setAttribute('aria-valuetext', value === 0 ? 'Muted' : `${value} percent`);
        mute.textContent = value === 0 ? 'UNMUTE' : 'MUTE';
        mute.setAttribute('aria-pressed', String(value === 0));
        if (!save) return;
        try { localStorage.setItem(`vb-cosmetic-${cue}-volume`, String(value / 100)); } catch { /* per-viewer convenience */ }
        window.dispatchEvent(new CustomEvent('vb-cosmetic-volume', { detail: { cue, volume: value / 100 } }));
        const audition = this.host.inspector.audition;
        if (audition.active?.endsWith(`:${cue}`)) audition.setVolume(value / 100);
      };
      slider.addEventListener('input', () => update(true));
      slider.addEventListener('keydown', event => { if (event.key !== 'Escape' && event.key !== 'Tab') event.stopPropagation(); });
      mute.addEventListener('click', () => { slider.value = Number(slider.value) === 0 ? String(lastVolume) : '0'; update(true); });
      update();
    }
    return details;
  }
}
