// MASTERY: one ladder per weapon, arsenal rewards and the long combat chase.
import { MASTERY_RULES_TEXT, MASTERY_TIERS, PROGRESSION_TREE, treeNode } from '../../../../shared/career.js';
import { weaponImagePath } from '../hud-support.js';
import { format, masteryCards, tileState } from './armory-model.js';
import { art, bar, button, glyph, node } from './inspector.js';
import { focusKey, restoreFocus, rovingKeys, rovingSync } from './focus-nav.js';

const ARSENAL = PROGRESSION_TREE.filter(item => item.arsenal);
const CHASE = PROGRESSION_TREE.filter(item => item.combatScore);

export class MasteryPanel {
  constructor(panel, host) {
    this.panel = panel;
    this.host = host;
    this.sort = 'closest';
    this.expanded = null;
    this.header = node('div', panel, '', 'vb-track-head');
    node('h3', this.header, 'WEAPON MASTERY');
    this.summary = node('p', this.header, '', 'vb-mastery-summary');
    button(this.header, 'ARSENAL REWARDS', 'vb-track-link', () => {
      this.arsenal.querySelector('.vb-arsenal-tile')?.focus({ preventScroll: true });
      this.arsenal.scrollIntoView?.({ block: 'start', behavior: 'instant' });
    });
    const toolbar = node('div', panel, '', 'vb-mastery-tools');
    const sort = node('div', toolbar, '', 'vb-mastery-sort');
    sort.setAttribute('role', 'group');
    sort.setAttribute('aria-label', 'Sort weapons');
    this.sortButtons = [['closest', 'CLOSEST TIER'], ['all', 'WEAPON ORDER']].map(([id, label]) => {
      const control = button(sort, label, 'vb-mastery-sort-button', () => {
        if (this.sort === id) return;
        this.sort = id;
        this.render();
      });
      control.dataset.masterySort = id;
      control.dataset.focusKey = `sort:${id}`;
      return control;
    });
    const guide = button(toolbar, 'HOW TO SCORE', 'vb-track-link vb-mastery-guide', () => {
      rules.hidden = !rules.hidden;
      guide.setAttribute('aria-expanded', String(!rules.hidden));
    });
    const rules = node('p', toolbar, MASTERY_RULES_TEXT, 'vb-mastery-rules');
    rules.id = 'armory-mastery-rules';
    rules.hidden = true;
    guide.setAttribute('aria-expanded', 'false');
    guide.setAttribute('aria-controls', rules.id);
    this.grid = node('ul', panel, '', 'vb-mastery-grid');
    this.grid.id = 'armory-mastery-grid';
    this.grid.setAttribute('aria-label', 'Weapon mastery');
    rovingKeys(this.grid, '.vb-mastery-card');
    // The open ladder lives inside the grid, on its own line under its weapon's row.
    this.ladderRow = node('li', this.grid, '', 'vb-mastery-ladder-row');
    this.detail = node('section', this.ladderRow, '', 'vb-mastery-detail');
    this.detail.id = 'armory-mastery-detail';
    this.detail.hidden = true;
    this.arsenal = node('section', panel, '', 'vb-arsenal');
    // Tiles inspect; owned ones equip through #armory-action.
    panel.addEventListener('click', event => {
      const tile = event.target.closest?.('[data-mastery-node]');
      if (tile) host.inspector.inspect(tile.dataset.masteryNode, { pin: true, reveal: true });
    });
    panel.addEventListener('pointerover', event => {
      const tile = event.target.closest?.('[data-mastery-node]');
      if (tile) host.inspector.preview(tile.dataset.masteryNode);
    });
    // Leaving the arsenal list or a ladder reverts to the pinned target.
    for (const list of [this.arsenal, this.detail]) {
      list.addEventListener('pointerleave', () => host.inspector.revert());
      list.addEventListener('focusin', event => {
        const tile = event.target.closest?.('[data-mastery-node]');
        if (tile) host.inspector.preview(tile.dataset.masteryNode);
      });
      list.addEventListener('focusout', event => {
        if (!event.relatedTarget || !list.contains(event.relatedTarget)) host.inspector.revert();
      });
    }
  }

  get profile() { return this.host.profile; }

  render() {
    const profile = this.profile;
    if (!profile) return;
    const key = focusKey(this.panel);
    for (const control of this.sortButtons) control.setAttribute('aria-pressed', String(control.dataset.masterySort === this.sort));
    this.cards = masteryCards(profile, this.sort);
    this.summary.textContent = `${this.cards.filter(card => !card.next).length} / ${this.cards.length} MASTERED`;
    this.renderGrid();
    this.renderDetail(profile);
    this.renderArsenal(profile);
    restoreFocus(this.panel, key);
  }

  renderArsenal(profile) {
    this.arsenal.replaceChildren();
    const heading = node('div', this.arsenal, '', 'vb-track-head');
    node('h3', heading, 'ARSENAL REWARDS');
    button(heading, 'BACK TO TIERS', 'vb-track-link', () => {
      this.sortButtons.find(control => control.dataset.masterySort === this.sort).focus({ preventScroll: true });
      this.header.scrollIntoView?.({ block: 'start', behavior: 'instant' });
    });
    const list = node('ul', this.arsenal, '', 'vb-arsenal-list');
    for (const item of [...ARSENAL, ...CHASE]) {
      const tile = tileState(profile, item.id);
      const requirement = tile.requirements[1];
      const row = node('li', list, '', 'vb-arsenal-row');
      const control = button(row, '', 'vb-arsenal-tile');
      control.dataset.masteryNode = item.id;
      control.dataset.state = tile.state;
      control.dataset.focusKey = `mastery-node:${item.id}`;
      if (this.host.isNew(item.id)) control.dataset.new = item.id;
      art(control, item, 'thumb');
      const copy = node('span', control, '', 'vb-arsenal-copy');
      node('strong', copy, item.name);
      const line = item.arsenal
        ? `${format(requirement.current)} / ${format(requirement.target)} WEAPONS AT ${MASTERY_TIERS.find(tier => tier.id === item.arsenal.tier).name}`
        : `${format(requirement.current)} / ${format(requirement.target)} COMBAT SCORE · LV ${item.level}`;
      node('span', copy, line, 'vb-arsenal-line');
      bar(copy, requirement.current, requirement.target, `${item.name}: ${format(requirement.current)} of ${format(requirement.target)}`);
      stateTag(control, tile);
    }
  }

  renderGrid() {
    this.grid.replaceChildren();
    for (const card of this.cards) {
      const item = node('li', this.grid, '', 'vb-mastery-item');
      const control = button(item, '', 'vb-mastery-card', () => this.toggle(card.weapon));
      control.dataset.weaponMastery = card.weapon;
      control.dataset.focusKey = `mastery:${card.weapon}`;
      control.dataset.progress = !card.next ? 'master' : card.score ? 'active' : 'start';
      control.setAttribute('aria-controls', 'armory-mastery-detail');
      const fresh = card.rewards.filter(reward => this.host.isNew(reward.id)).map(reward => reward.id);
      if (fresh.length) { control.dataset.new = card.weapon; control.newIds = fresh; }
      const stage = node('span', control, '', 'vb-mastery-stage');
      const icon = node('img', stage, '', 'vb-mastery-icon');
      icon.src = weaponImagePath(card.weapon);
      icon.alt = '';
      icon.loading = 'lazy';
      const pips = node('span', stage, '', 'vb-mastery-pips');
      for (const tier of card.tiers) {
        const pip = node('span', pips, '', 'vb-mastery-pip');
        pip.dataset.reached = String(tier.reached);
        pip.dataset.tier = tier.id;
        pip.style.setProperty('--tier-color', tier.color);
        pip.setAttribute('title', `${tier.name}${tier.reached ? ' reached' : ''}`);
      }
      const copy = node('span', control, '', 'vb-mastery-copy');
      node('strong', copy, card.name, 'vb-mastery-name');
      node('span', copy, `, ${card.tierId ? MASTERY_TIERS[card.tier].name : 'no tier yet'}`, 'vb-sr');
      const target = card.next?.score ?? MASTERY_TIERS.at(-1).score;
      const score = node('span', copy, '', 'vb-mastery-score');
      node('span', score, card.next ? `${format(card.score)} / ${format(target)} SCORE` : `${format(card.score)} SCORE`);
      node('strong', score, card.next ? `${format(target - card.score)} TO GO` : 'MASTER');
      bar(copy, card.score, target, `${card.name}: ${format(card.score)} of ${format(target)} mastery score`);
      const next = node('span', copy, '', 'vb-mastery-next');
      if (card.nextReward) node('span', next, 'NEXT');
      node('span', next, card.nextReward?.name || 'All tiers complete');
    }
  }

  toggle(weapon) {
    this.expanded = this.expanded === weapon ? null : weapon;
    this.renderDetail(this.profile);
    if (this.expanded) {
      const card = this.cards.find(entry => entry.weapon === weapon);
      this.host.inspector.inspect(card.next?.reward || card.rewards.at(-1)?.id, { pin: true, acknowledge: false });
      this.reveal();
    } else {
      const closed = this.grid.querySelector(`[data-weapon-mastery=${weapon}]`);
      rovingSync(this.grid, '.vb-mastery-card', closed);
      closed?.focus();
    }
  }

  /** Deep link: expand one weapon's ladder and scroll it into view. */
  show(weapon) {
    this.expanded = weapon;
    if (this.cards) this.renderDetail(this.profile);
    else this.render();
    this.reveal();
  }

  /** Show the whole ladder if it fits. On phones, start at the ladder's first tier. */
  reveal() {
    const card = this.grid.querySelector(`[data-weapon-mastery=${this.expanded}]`);
    if (!card) return;
    const height = this.panel.clientHeight;
    const fits = card.offsetHeight + this.detail.offsetHeight + 24 <= height;
    const block = !fits && this.detail.offsetHeight < height ? 'end' : 'start';
    (fits ? card : this.detail).scrollIntoView?.({ block, behavior: 'instant' });
  }

  renderDetail(profile) {
    this.detail.replaceChildren();
    const card = this.expanded && this.cards.find(entry => entry.weapon === this.expanded);
    const selected = card && this.grid.querySelector(`[data-weapon-mastery=${card.weapon}]`);
    for (const control of this.grid.querySelectorAll('.vb-mastery-card')) control.setAttribute('aria-expanded', String(control === selected));
    rovingSync(this.grid, '.vb-mastery-card', selected);
    this.detail.hidden = !card;
    this.ladderRow.hidden = !card;
    // Keep the grid mounted when switching ladders so focus and decoded art survive.
    if (!card) { this.grid.append(this.ladderRow); return; }
    selected.parentElement.after(this.ladderRow);
    const header = node('div', this.detail, '', 'vb-track-head');
    const title = node('h3', header, `${card.name} MASTERY`);
    title.id = 'armory-tier-title';
    this.detail.setAttribute('aria-labelledby', title.id);
    const close = button(header, 'HIDE TIERS', 'vb-track-link', () => this.toggle(card.weapon));
    close.dataset.focusKey = 'mastery:collapse';
    const ladder = node('ol', this.detail, '', 'vb-mastery-ladder');
    MASTERY_TIERS.forEach((tier, at) => {
      const row = node('li', ladder, '', 'vb-mastery-tier');
      row.dataset.tier = tier.id;
      row.dataset.reached = String(card.tier >= at);
      if (tier.id === card.next?.id) row.setAttribute('aria-current', 'step');
      row.style.setProperty('--tier-color', tier.color);
      // The rail to the next medal fills like the weapon card's bar: score over that tier's threshold.
      const ahead = MASTERY_TIERS[at + 1];
      if (ahead) row.style.setProperty('--rail', String(card.tier > at ? 1 : card.tier === at ? Math.min(1, card.score / ahead.score) : 0));
      const head = node('div', row, '', 'vb-mastery-tier-head');
      node('h4', head, `${tier.numeral} · ${tier.name}`);
      node('span', head, `${format(tier.score)} SCORE`, 'vb-mastery-threshold');
      const tiles = node('div', row, '', 'vb-mastery-tiles');
      const rewards = card.rewards.filter(reward => reward.tierId === tier.id);
      for (const reward of rewards) {
        const item = treeNode(reward.id);
        const tile = tileState(profile, reward.id);
        const control = button(tiles, '', 'vb-mastery-tile');
        control.dataset.masteryNode = reward.id;
        control.dataset.state = tile.state;
        control.dataset.focusKey = `mastery-node:${reward.id}`;
        if (this.host.isNew(reward.id)) control.dataset.new = reward.id;
        art(control, item, 'thumb');
        node('span', control, item.name, 'vb-mastery-tile-name');
        stateTag(control, tile);
      }
    });
    const stats = node('dl', this.detail, '', 'vb-mastery-stats');
    for (const [label, value] of [['HUMAN KILLS', card.kills], ['BOT KILLS', card.botKills], ['HEADSHOTS', card.headshots], ['SCORE', card.score]]) {
      const entry = node('div', stats);
      node('dt', entry, label);
      node('dd', entry, format(value));
    }
    const tune = button(this.detail, 'TUNE IN WEAPONS', 'vb-btn', () => this.host.open({ tab: 'weapons', weapon: card.weapon }));
    tune.dataset.openWeapon = card.weapon;
    tune.dataset.focusKey = `tune:${card.weapon}`;
  }
}

/** Keep additional level or parent gates visible when the score alone won't unlock a reward. */
function stateTag(parent, tile) {
  const tag = node('span', parent, '', 'vb-armory-chip');
  glyph(tag, tile.owned ? tile.state : 'locked');
  if (tile.owned) return node('span', tag, tile.state === 'equipped' ? 'EQUIPPED' : 'UNLOCKED');
  if (tile.blockedByParent || tile.xpToGo) return node('span', tag, tile.chip || 'LOCKED');
  const pending = tile.requirements.find(entry => !entry.complete);
  if (!pending) return node('span', tag, 'LOCKED');
  const remaining = pending.target - pending.current;
  const unit = tile.item.arsenal ? (remaining === 1 ? 'WEAPON' : 'WEAPONS') : (remaining === 1 ? 'PT' : 'PTS');
  node('span', tag, `${format(remaining)} ${unit} LEFT`);
}

