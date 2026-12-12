// The landing page shares the inspector and WebGL preview with all four workspaces.
// Only the player's chosen target and read receipts are local. Grants come from careerView.
import { CAREER_CATALOG, CAREER_REWARD_RULES, careerItemState, nextGoals, treeNode } from '../../../../shared/career.js';
import { KITS } from '../../../../shared/conquest-contract.js';
import { KIT_MENU_ORDER, kitUnlockLevel } from '../../../../shared/conquest-kits.js';
import { format, levelTrack } from './armory-model.js';
import { art, bar, button, glyph, node, setBar } from './inspector.js';
import { focusKey, restoreFocus, rovingKeys, rovingSync } from './focus-nav.js';
import {
  COLLECTIONS, LEVEL_REWARDS, collected, defaultReward, markerLabel,
  remainingText, reviewQueue, rewardLabel, rewardType,
} from './career-path.js';

const MATCH = CAREER_REWARD_RULES.find(rule => rule.id === 'match');
const CLASSES = KIT_MENU_ORDER.filter(id => kitUnlockLevel(id) > 1)
  .sort((a, b) => kitUnlockLevel(a) - kitUnlockLevel(b));
const CARD = '[data-reward]';

export class CareerPanel {
  constructor(panel, host) {
    this.panel = panel;
    this.host = host;
    this.cards = new Map();
    this.reset();
    this.theatre = node('div', panel, '', 'vb-career-theatre');
    const intro = node('section', this.theatre, '', 'vb-career-intro');
    intro.setAttribute('aria-label', 'Your career');
    const heading = node('div', intro, '', 'vb-career-heading');
    node('span', heading, 'ARMORY', 'vb-career-wordmark').setAttribute('aria-hidden', 'true');
    this.identity = button(heading, '', 'vb-career-identity', () => this.host.accountButton.click());
    this.rank = node('h3', intro, '', 'vb-career-rank');
    const meter = node('div', intro, '', 'vb-career-meter');
    this.bar = bar(meter, 0, 1, 'Loading career', 'vb-armory-bar vb-career-level-bar');
    this.toLevel = node('span', meter, '', 'vb-career-level-chip');
    this.left = node('p', intro, '', 'vb-career-left');
    this.earn = button(intro, '', 'vb-career-tip', () => this.openGuide());
    this.target = button(intro, '', 'vb-career-target', () => this.goTo(this.host.trackedId || this.next, true));
    this.display = node('div', this.theatre, '', 'vb-career-display');
    this.reveal = node('div', this.display, '', 'vb-career-reveal');
    this.reveal.setAttribute('aria-hidden', 'true');
    const path = node('section', panel, '', 'vb-reward-path');
    path.setAttribute('aria-label', 'Career rewards');
    const nav = node('div', path, '', 'vb-path-nav');
    this.groups = node('div', nav, '', 'vb-path-groups');
    this.groups.setAttribute('role', 'group');
    this.groups.setAttribute('aria-label', 'Reward list');
    this.filters = {};
    for (const [id, label] of [['levels', 'LEVELS'], ['collections', 'SETS'], ['goals', 'GOALS'], ['new', 'NEW']]) {
      const control = button(this.groups, label, 'vb-path-filter', () => this.browse(id));
      control.dataset.group = id;
      this.filters[id] = control;
    }
    this.freshCount = node('span', this.filters.new);
    this.count = node('span', nav, '', 'vb-path-count');
    this.previous = button(nav, '‹', 'vb-path-step', () => this.step(-1));
    this.previous.setAttribute('aria-label', 'Previous reward');
    this.forward = button(nav, '›', 'vb-path-step', () => this.step(1));
    this.forward.setAttribute('aria-label', 'Next reward');
    this.sets = node('div', path, '', 'vb-path-sets');
    this.sets.setAttribute('role', 'group');
    this.sets.setAttribute('aria-label', 'Collections');
    this.setButtons = COLLECTIONS.map(([name], index) => {
      const control = button(this.sets, '', 'vb-path-set', () => this.browse('collections', index));
      node('span', control, name);
      node('span', control);
      return control;
    });
    this.row = node('div', path, '', 'vb-reward-row');
    this.row.setAttribute('role', 'group');
    this.row.setAttribute('aria-label', 'Rewards. Use the arrow keys to browse.');
    this.selection = node('p', path, '', 'vb-sr');
    this.selection.setAttribute('role', 'status');
    rovingKeys(this.row, CARD, { orientation: 'horizontal', onMove: el => this.select(el.dataset.reward, true) });
    // Rotation changes the number and width of cards. Only move the rail,
    // without re-selecting (and potentially acknowledging) a fresh reward.
    if (typeof ResizeObserver !== 'undefined') {
      this.railObserver = new ResizeObserver(() => this.centerSelection());
      this.railObserver.observe(this.row);
    }
  }

  centerSelection() {
    const active = this.cards.get(this.selected);
    if (!active || !this.row.clientWidth) return;
    this.row.scrollLeft = Math.max(0, active.offsetLeft - (this.row.clientWidth - active.offsetWidth) / 2);
  }

  dispose() {
    this.railObserver?.disconnect();
  }

  reset() {
    this.group = 'levels';
    this.index = 0;
    this.selected = null;
    this.queue = [];
    this.goals = [];
    this.next = null;
    this.cards.clear();
    this.row?.replaceChildren();
    if (this.panel) this.panel.scrollTop = 0;
  }

  place(active) {
    const { inspector, body } = this.host;
    if (active === (inspector.root.parentElement === this.theatre)) return;
    if (active) {
      this.display.append(inspector.stage, inspector.toolbarSlot);
      this.theatre.append(inspector.root);
    } else {
      inspector.root.insertBefore(inspector.stage, inspector.kicker);
      inspector.secondary.append(inspector.toolbarSlot);
      body.append(inspector.root);
    }
    inspector.root.scrollTop = 0;
  }

  openGuide() {
    this.host.setTab('progress');
    const { earn, classes } = this.host.progress;
    earn.open = true;
    const heading = this.kit ? classes.querySelector('h3') : earn.querySelector('summary');
    if (this.kit) heading.tabIndex = -1;
    heading.focus({ preventScroll: true });
    heading.scrollIntoView?.({ block: 'start' });
  }

  renderGuide(level) {
    this.kit = level > 1 && CLASSES.find(id => kitUnlockLevel(id) > level);
    this.earn.replaceChildren();
    this.earn.title = 'How to earn XP';
    if (this.kit) {
      node('strong', this.earn, `${KITS[this.kit].label} · LV ${kitUnlockLevel(this.kit)}`);
      node('span', this.earn, 'Next Conquest class');
      this.earn.title = 'Conquest classes and XP';
    } else if (level === 1) {
      node('strong', this.earn, `+${format(MATCH.xp)} XP`);
      node('span', this.earn, MATCH.label);
      node('small', this.earn, 'PER MATCH');
      this.earn.title = `${MATCH.label} · +${format(MATCH.xp)} XP. Training gives no XP.`;
    } else {
      node('strong', this.earn, 'XP GUIDE');
      node('span', this.earn, 'Match and objective rewards');
    }
    this.earn.setAttribute('aria-label', `${this.earn.firstElementChild.textContent}. ${this.earn.title}`);
  }

  render() {
    const { profile, playerName, accounts } = this.host;
    const fresh = this.host.newIds();
    this.queue = reviewQueue(profile, this.queue, fresh);
    this.goals = nextGoals(profile).map(goal => treeNode(goal.id));
    this.next = this.goals[0]?.id;
    const { stars } = this.host.levelText();
    this.identity.textContent = accounts?.user ? `${playerName.textContent}  ›` : accounts ? 'SAVE GUEST CAREER  ›' : 'CAREER & UNLOCKS';
    this.identity.disabled = !accounts;
    this.identity.title = this.host.accountDescription.textContent;
    this.rank.replaceChildren();
    node('span', this.rank, `LV ${profile.level}${stars ? ' ' + stars : ''}`);
    node('strong', this.rank, this.host.titleOf().name);
    const into = profile.xp - profile.levelStart, span = profile.nextLevel - profile.levelStart;
    setBar(this.bar, into, span, `${format(into)} of ${format(span)} XP to level ${profile.level + 1}`);
    this.toLevel.textContent = `LV ${profile.level + 1}`;
    this.left.textContent = `${format(profile.nextLevel - profile.xp)} XP REMAINING`;
    this.renderGuide(profile.level);
    this.syncNew();
    if (!this.selected || !this.items().some(item => item.id === this.selected)) {
      this.goTo(defaultReward(profile, this.host.trackedId, fresh));
    } else {
      this.renderCards();
    }
  }

  items() {
    if (this.group === 'collections') return COLLECTIONS[this.index][1];
    if (this.group === 'new') return this.queue.map(treeNode);
    if (this.group === 'goals') {
      // A pinned long-term goal or one of its prerequisites may sit outside the nearest three.
      const ids = new Set([this.host.trackedId, ...this.goals.map(item => item.id), this.selected]);
      return [...ids].map(treeNode).filter(Boolean);
    }
    return LEVEL_REWARDS;
  }

  browse(group, index = this.index) {
    this.group = group;
    this.index = index;
    this.selected = null;
    const items = this.items();
    this.selected = items.find(item => this.host.isNew(item.id))?.id ||
      items.find(item => item.id === this.host.trackedId)?.id ||
      items.find(item => item.id === this.next)?.id ||
      items.find(item => !this.host.profile.owned.includes(item.id))?.id || items[0]?.id;
    this.renderCards();
  }

  goTo(id, deliberate = false) {
    const item = treeNode(id);
    if (!item || item.retired) return;
    this.selected = id;
    this.group = this.queue.includes(id) ? 'new' : levelTrack(item) ? 'levels' : 'goals';
    this.renderCards(deliberate);
    if (deliberate) this.cards.get(id)?.focus({ preventScroll: true });
  }

  syncNew() {
    const count = this.host.newIds().length;
    this.filters.new.hidden = !this.queue.length;
    this.freshCount.textContent = count ? String(count) : '';
    this.filters.goals.hidden = !(this.goals.length || this.host.trackedId || this.group === 'goals');
    this.syncTarget();
  }

  syncTarget() {
    const { trackedId } = this.host;
    const target = treeNode(trackedId || this.next);
    this.target.hidden = !target || (!trackedId && target.id === this.selected);
    this.earn.hidden = !this.target.hidden;
    this.target.replaceChildren();
    if (target) {
      node('span', this.target, trackedId ? 'TRACKING' : 'UP NEXT');
      node('strong', this.target, rewardLabel(target));
      this.target.title = remainingText(this.host.profile, target);
    }
    for (const [id, el] of this.cards) el.dataset.tracked = String(id === trackedId);
  }

  renderCards(deliberate = false) {
    const items = this.items(), profile = this.host.profile;
    const key = focusKey(this.row);
    for (const [id, control] of Object.entries(this.filters)) control.setAttribute('aria-pressed', String(id === this.group));
    this.sets.hidden = this.group !== 'collections';
    for (const [i, control] of this.setButtons.entries()) {
      const set = COLLECTIONS[i][1];
      control.setAttribute('aria-pressed', String(i === this.index));
      control.lastElementChild.textContent = `${collected(profile, set)}/${set.length}`;
    }
    this.count.textContent = `${collected(profile)} / ${CAREER_CATALOG.length} UNLOCKED`;
    this.cards.clear();
    this.row.replaceChildren();
    for (const item of items) {
      const state = careerItemState(profile, item);
      const card = button(this.row, '', 'vb-reward-card', () => this.select(item.id, true));
      card.dataset.reward = item.id;
      card.dataset.focusKey = `reward:${item.id}`;
      card.dataset.state = state.status;
      this.cards.set(item.id, card);
      const marker = node('span', card, '', 'vb-reward-marker');
      if (state.owned && !state.locked) glyph(marker, 'owned');
      else node('span', marker, markerLabel(item));
      const body = node('span', card, '', 'vb-reward-face');
      art(body, item, 'thumb', 'vb-reward-art', { profile, playerName: this.host.playerName.textContent });
      const name = node('strong', body, rewardLabel(item), 'vb-reward-name');
      if (name.textContent.length > 12) name.dataset.long = '';
      const label = node('span', body, '', 'vb-reward-kind');
      glyph(label, state.owned && !state.locked ? 'owned' : 'locked');
      node('span', label, rewardType(item));
      const text = remainingText(profile, item);
      const describe = () => {
        const fresh = this.host.isNew(item.id);
        card.setAttribute('aria-label', `${fresh ? 'New, ' : ''}${item.name}, ${rewardType(item)}, ${text}`);
        card.title = `${item.name} · ${text}`;
        if (fresh) {
          card.dataset.new = item.id;
          node('span', body, 'NEW', 'vb-reward-new');
        } else body.querySelector('.vb-reward-new')?.remove();
      };
      card.onSeen = describe;
      describe();
    }
    if (this.selected) this.select(this.selected, deliberate);
    restoreFocus(this.row, key);
  }

  step(direction) {
    const ids = [...this.cards.keys()];
    const id = ids[ids.indexOf(this.selected) + direction];
    if (id) this.select(id, true);
  }

  select(id, deliberate = false) {
    const active = this.cards.get(id);
    if (!active) return;
    const fresh = this.host.isNew(id);
    this.selected = id;
    for (const card of this.cards.values()) card.setAttribute('aria-pressed', String(card === active));
    rovingSync(this.row, CARD, active);
    const ids = [...this.cards.keys()];
    this.previous.disabled = id === ids[0];
    this.forward.disabled = id === ids.at(-1);
    // Keep the focus target in view without scrolling the surrounding page on a phone.
    this.centerSelection();
    this.host.inspector.inspect(id, { pin: true, acknowledge: deliberate });
    this.syncTarget();
    this.reveal.hidden = !fresh;
    this.reveal.textContent = fresh ? 'NEW UNLOCK' : '';
    this.selection.textContent = active.getAttribute('aria-label');
  }
}
