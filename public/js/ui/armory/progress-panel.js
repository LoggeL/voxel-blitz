// UNLOCKS: browse the reward tree or find a specific reward, then see how to earn it.
import {
  CAREER_REWARD_RULES, KIND_LABELS, MASTERY_TIERS, PROGRESSION_TREE, legacyCareerLevel, nextGoals, treeNode, upcomingUnlocks, xpForLevel,
} from '../../../../shared/career.js';
import { KITS } from '../../../../shared/conquest-contract.js';
import { KIT_ABILITY_LABELS, KIT_MENU_ORDER, kitUnlockLevel } from '../../../../shared/conquest-kits.js';
import { recordRows } from '../../../../shared/invasion/extras/encore.js';
import { LEVEL_BRANCHES, badgeName, branchLanes, format, journey, levelTrack, tileState, weaponName } from './armory-model.js';
import { classIcon, iconImage } from '../cosmetic-preview.js';
import { art, bar, button, glyph, node } from './inspector.js';
import { focusKey, restoreFocus, rovingSync, treeKeys } from './focus-nav.js';

const FILTERS = [['all', 'ALL'], ...LEVEL_BRANCHES.map(branch => [branch.id, branch.name])];
/** Rows of the Invasion record (`profile.invasion`); co-op operations are not in MATCHES or WINS. */
const INVASION_ROWS = [['matches', 'Operations completed'], ['wins', 'Operations won'], ['bestWave', 'Best wave survived'],
  ['waves', 'Waves survived'], ['units', 'Units destroyed'], ['structures', 'Structures built']];
const TREE_STATE = { equipped: 'unlocked', owned: 'unlocked', next: 'next', locked: 'locked' };
const BRANCHES = LEVEL_BRANCHES.map(branch => ({
  ...branch, items: PROGRESSION_TREE.filter(item => item.branch === branch.id), lanes: branchLanes(branch.id),
}));

function matchesReward(item, query) {
  const level = /^(?:lv|level)?\s*(\d+)$/.exec(query);
  if (level) return item.level === Number(level[1]);
  return [item.name, KIND_LABELS[item.kind], item.collection, item.weapon && weaponName(item.weapon)]
    .some(field => field?.toLowerCase().includes(query));
}

function jumpToSection(target) {
  target.tabIndex = -1;
  target.focus({ preventScroll: true });
  target.scrollIntoView?.({ block: 'start', behavior: 'instant' });
}

export class ProgressPanel {
  constructor(panel, host) {
    this.panel = panel;
    this.host = host;
    this.filter = null;
    this.treeSection = node('section', panel, '', 'vb-armory-tree');
    const header = node('div', this.treeSection, '', 'vb-track-head');
    node('h3', header, 'REWARD TREE');
    this.summary = node('p', header, '', 'vb-tree-summary');
    this.summary.setAttribute('role', 'status');
    const links = node('div', header, '', 'vb-track-links');
    button(links, 'GOALS', 'vb-track-link', () => jumpToSection(this.goals.querySelector('h3')));
    button(links, 'CLASSES & XP', 'vb-track-link', () => {
      this.earn.open = true;
      jumpToSection(this.classes.querySelector('h3'));
    });
    const toolbar = node('div', this.treeSection, '', 'vb-track-toolbar');
    this.filters = node('div', toolbar, '', 'vb-tree-filters');
    this.filters.setAttribute('role', 'group');
    this.filters.setAttribute('aria-label', 'Tree branches');
    for (const [id, label] of FILTERS) {
      const control = button(this.filters, label, 'vb-tree-filter', () => this.setFilter(id));
      control.dataset.filter = id;
      control.dataset.focusKey = `filter:${id}`;
    }
    const search = node('label', toolbar, '', 'vb-tree-search');
    node('span', search, 'Find a reward by name, type, collection or level', 'vb-sr');
    this.search = node('input', search);
    this.search.type = 'search';
    this.search.value = '';
    this.search.placeholder = 'Reward or level';
    this.search.setAttribute('aria-controls', 'progression-tree');
    this.search.addEventListener('input', () => this.renderTree());
    this.search.addEventListener('keydown', event => {
      if (event.key === 'Escape' && this.search.value) {
        event.preventDefault();
        event.stopPropagation();
        this.search.value = '';
        this.renderTree();
      }
      if (event.key === 'Enter' && !event.isComposing && this.search.value.trim()) {
        event.preventDefault();
        const first = this.tree.querySelector('[role=treeitem]');
        if (first) this.selectNode(first.dataset.treeNode, { from: first });
      }
    });
    this.tree = node('div', this.treeSection, '', 'vb-tree');
    this.tree.id = 'progression-tree';
    treeKeys(this.tree, { onMove: item => {
      // Focusing a treeitem can center its entire subtree and hide the row itself.
      item.firstElementChild?.scrollIntoView?.({ block: 'nearest', behavior: 'instant' });
      this.host.inspector.preview(item.dataset.treeNode);
    } });
    this.tree.addEventListener('click', event => {
      const item = event.target.closest?.('[role=treeitem]');
      if (item) this.selectNode(item.dataset.treeNode, { from: item });
    });
    this.tree.addEventListener('keydown', event => {
      if (event.key !== 'Enter' && event.key !== ' ') return;
      const item = event.target.closest?.('[role=treeitem]');
      if (!item || item !== event.target) return;
      event.preventDefault();
      this.selectNode(item.dataset.treeNode, { from: item });
    });
    this.tree.addEventListener('pointerover', event => {
      const item = event.target.closest?.('[role=treeitem]');
      if (item) this.host.inspector.preview(item.dataset.treeNode);
    });
    this.tree.addEventListener('pointerleave', () => this.host.inspector.revert());
    this.goals = node('section', panel, '', 'vb-armory-goals');
    this.journey = node('section', panel, '', 'vb-armory-journey');
    this.intro = node('section', panel, '', 'vb-armory-intro');
    this.intro.hidden = true;
    // Conquest classes opened by career level: display-only rows, not tree nodes.
    this.classes = node('section', panel, '', 'vb-career-classes');
    this.invasion = node('details', panel, '', 'vb-armory-earn vb-armory-invasion');
    this.invasion.hidden = true;
    const earn = this.earn = node('details', panel, '', 'vb-armory-earn');
    node('summary', earn, 'HOW TO EARN XP');
    const table = node('table', earn, '', 'vb-armory-earn-table');
    const body = node('tbody', table);
    for (const rule of CAREER_REWARD_RULES) {
      const row = node('tr', body);
      row.dataset.reward = rule.id;
      node('th', row, rule.label).setAttribute('scope', 'row');
      node('td', row, `+${format(rule.xp)} XP`);
    }
    node('p', earn, 'Training gives no XP. Rewards unlock automatically when you meet their requirements and own the previous reward.', 'vb-armory-earn-note');
    const footer = node('div', panel, '', 'vb-track-foot');
    node('p', footer, 'Cosmetics never change combat stats.', 'vb-armory-fairness');
    button(footer, 'BACK TO TREE', 'vb-track-link', () => jumpToSection(this.treeSection.querySelector('h3')));
  }

  get profile() { return this.host.profile; }

  /** Mobile shows one branch, defaulting to the branch of the top upcoming unlock. */
  defaultFilter() {
    if (!this.host.mobile) return 'all';
    return upcomingUnlocks(this.profile, 1)[0]?.branch || 'all';
  }

  setFilter(id) {
    this.filter = id;
    const key = focusKey(this.panel);
    this.renderTree();
    restoreFocus(this.panel, key);
  }

  render() {
    const profile = this.profile;
    if (!profile) return;
    this.filter ??= this.defaultFilter();
    const key = focusKey(this.panel);
    this.renderGoals(profile);
    this.renderIntro(profile);
    this.syncNew();
    this.renderJourney(profile);
    this.renderTree();
    this.renderClasses(profile);
    this.renderInvasion(profile);
    restoreFocus(this.panel, key);
  }

  /** Shown once the career has played Invasion. */
  renderInvasion(profile) {
    const record = profile.invasion;
    this.invasion.hidden = !record;
    this.invasion.replaceChildren();
    if (!record) return;
    node('summary', this.invasion, 'INVASION RECORD');
    const body = node('tbody', node('table', this.invasion, '', 'vb-armory-earn-table'));
    for (const [key, label] of INVASION_ROWS) {
      const row = node('tr', body);
      row.dataset.stat = key;
      node('th', row, label).setAttribute('scope', 'row');
      node('td', row, format(record[key] || 0));
    }
    // The furthest wave per difficulty and team size (shared/invasion/extras/encore.js).
    for (const best of recordRows(record.best)) {
      const row = node('tr', body);
      row.dataset.stat = `best-${best.key}`;
      node('th', row, `Best wave, ${best.text.toLowerCase()}`).setAttribute('scope', 'row');
      node('td', row, format(best.wave));
    }
    node('p', this.invasion, 'Invasion is co-op: its operations are counted here, not in MATCHES or WINS.', 'vb-armory-earn-note');
  }

  /** Conquest class unlocks as level rewards (the server gates deploys on the same levels). */
  renderClasses(profile) {
    this.classes.replaceChildren();
    node('h3', this.classes, 'CONQUEST CLASSES', 'vb-career-classes-title');
    const list = node('ul', this.classes, '', 'vb-career-classes-list');
    for (const id of KIT_MENU_ORDER.filter(kit => kitUnlockLevel(kit) > 1)) {
      const level = kitUnlockLevel(id), open = (profile?.level || 1) >= level;
      const row = node('li', list, '', `vb-career-class${open ? ' is-open' : ''}`);
      row.dataset.state = open ? 'unlocked' : 'locked';
      const icon = classIcon(id);
      if (icon) iconImage(row, icon, 'vb-career-class-icon');
      node('strong', row, KITS[id].label);
      node('span', row, KIT_ABILITY_LABELS[KITS[id].ability] || '');
      const state = node('em', row);
      glyph(state, open ? 'owned' : 'locked');
      const remaining = Math.max(0, xpForLevel(level) - profile.xp);
      node('span', state, open ? `LV ${level} · UNLOCKED` : `${format(remaining)} XP TO LV ${level}`);
    }
    const base = KIT_MENU_ORDER.filter(kit => kitUnlockLevel(kit) === 1).map(kit => KITS[kit].label);
    node('p', this.classes, `${base.slice(0, -1).join(', ')} and ${base.at(-1)} are available from level 1. Pick your class when you deploy in Conquest.`, 'vb-armory-earn-note');
  }

  renderGoals(profile) {
    this.goals.replaceChildren();
    const header = node('div', this.goals, '', 'vb-track-head');
    node('h3', header, 'NEXT GOALS');
    this.goalMark = button(header, 'MARK ALL SEEN', 'vb-armory-link', () => { this.host.markAllSeen(); this.settleFocus(); });
    this.goalMark.dataset.markSeen = 'goals';
    this.goalMark.dataset.focusKey = 'mark-seen';
    const goals = nextGoals(profile);
    if (!goals.length) { node('p', this.goals, 'Every reward is unlocked.', 'vb-armory-empty'); return; }
    const list = node('ol', this.goals, '', 'vb-armory-goal-list');
    for (const goal of goals) {
      const item = treeNode(goal.id);
      const card = button(node('li', list), '', 'vb-goal-card', () => this.host.jumpTo(goal.id));
      card.dataset.goal = goal.type;
      card.dataset.target = goal.id;
      card.dataset.focusKey = `goal:${goal.type}`;
      art(card, item, 'thumb');
      const copy = node('span', card, '', 'vb-goal-copy');
      node('span', copy, goal.type === 'level' ? 'LEVEL REWARD' : goal.type === 'mastery' ? 'MASTERY' : item?.arsenal ? 'ARSENAL' : 'COMBAT', 'vb-goal-kicker');
      node('strong', copy, item?.name || goal.id, 'vb-goal-name');
      const line = goalLine(goal, item);
      node('span', copy, line, 'vb-goal-line');
      bar(copy, goal.current, goal.target, goalValueText(goal, item), 'vb-armory-bar vb-goal-bar');
    }
  }

  renderIntro(profile) {
    const store = this.host.seen;
    this.intro.replaceChildren();
    this.intro.hidden = !store?.showIntro;
    if (this.intro.hidden) return;
    const copy = node('div', this.intro);
    node('h3', copy, 'YOUR UNLOCKS');
    this.introCopy = node('p', copy);
    const legacy = legacyCareerLevel(profile.xp);
    if (legacy !== profile.level) node('p', copy, `Your level moved from ${legacy} to ${profile.level}.`, 'vb-armory-intro-level');
    const actions = node('div', this.intro, '', 'vb-armory-intro-actions');
    this.introMark = button(actions, 'MARK ALL SEEN', 'vb-btn', () => {
      this.host.markAllSeen();
      const next = this.intro.hidden ? null : this.intro.querySelector('[data-dismiss-intro]');
      if (next) next.focus({ preventScroll: true }); else this.settleFocus();
    });
    this.introMark.dataset.markSeen = 'intro';
    const done = button(actions, 'GOT IT', 'vb-btn', () => {
      store.dismissIntro();
      this.intro.hidden = true;
      this.syncNew();
      this.settleFocus();
    });
    done.dataset.dismissIntro = '';
    done.dataset.focusKey = 'dismiss-intro';
  }

  /** Deliberate inspections update NEW state without rebuilding the tree or moving focus. */
  syncNew() {
    if (!this.goalMark) return;
    const fresh = this.host.newIds().length;
    this.goalMark.hidden = !fresh || !this.intro.hidden;
    if (this.intro.hidden) return;
    this.introMark.hidden = !fresh;
    this.introCopy.textContent = fresh ? `${fresh} new reward${fresh === 1 ? ' is' : 's are'} waiting.` : 'All rewards marked seen.';
  }

  /** A control that removed itself hands focus to a stable target: the first goal, else the tab. */
  settleFocus() {
    const target = this.goals.querySelector('.vb-goal-card') || this.host.tabs?.progress;
    target?.focus({ preventScroll: true });
  }

  renderJourney(profile) {
    this.journey.replaceChildren();
    node('h3', this.journey, 'UPCOMING LEVELS');
    const model = journey(profile);
    const stars = model.stars ? ` ★${model.stars}` : '';
    if (model.complete) {
      node('p', this.journey, `ALL LEVEL REWARDS UNLOCKED · LEVEL ${model.level}${stars}`, 'vb-journey-complete');
      return;
    }
    const list = node('ol', this.journey, '', 'vb-journey');
    const you = node('li', list, '', 'vb-journey-you');
    node('span', you, `YOU · LV ${model.level}${stars}`, 'vb-journey-label');
    bar(you, Math.round(model.progress * 100), 100, `${format(profile.xp - profile.levelStart)} of ${format(profile.nextLevel - profile.levelStart)} XP to level ${profile.level + 1}`,
      'vb-armory-bar vb-journey-bar');
    for (const stop of model.stops) {
      const row = node('li', list, '', 'vb-journey-stop');
      row.dataset.level = String(stop.level);
      const circle = node('span', row, String(stop.level), 'vb-journey-level');
      circle.setAttribute('aria-label', `Level ${stop.level}`);
      node('span', row, `${format(stop.xpToGo)} XP AWAY`, 'vb-journey-away');
      const chips = node('div', row, '', 'vb-journey-chips');
      for (const id of stop.items) {
        const item = treeNode(id);
        const chip = button(chips, '', 'vb-journey-chip', () => this.host.jumpTo(id));
        chip.dataset.journey = id;
        chip.dataset.focusKey = `journey:${id}`;
        art(chip, item, 'thumb');
        node('span', chip, item.name);
        node('span', chip, `, ${KIND_LABELS[item.kind].toLowerCase()}, level ${stop.level}`, 'vb-sr');
      }
    }
  }

  renderTree() {
    const profile = this.profile;
    if (!profile) return;
    const filter = this.filter || 'all';
    const query = this.search.value.trim().toLowerCase();
    for (const control of this.filters.children) control.setAttribute('aria-pressed', String(control.dataset.filter === filter));
    const upcoming = new Set(upcomingUnlocks(profile, 3).map(item => item.id));
    const branches = BRANCHES.filter(branch => filter === 'all' || branch.id === filter)
      .map(branch => ({ ...branch, items: query ? branch.items.filter(item => matchesReward(item, query)) : branch.items }))
      .filter(branch => branch.items.length);
    const tiles = new Map(branches.flatMap(branch => branch.items.map(item => [item.id, tileState(profile, item.id)])));
    const unlocked = [...tiles.values()].filter(tile => tile.owned).length;
    this.summary.textContent = tiles.size ? `${unlocked} / ${tiles.size} UNLOCKED` : 'NO MATCHES';
    // Keep an individual branch's viewport stable across equipment and profile updates.
    const scroll = new Map();
    const columns = !query && branches.length > 1;
    if (columns && this.tree.dataset.columns === 'true') {
      for (const branch of this.tree.querySelectorAll('.vb-tree-branch')) {
        scroll.set(branch.dataset.branch, branch.querySelector('.vb-tree-lanes').scrollTop);
      }
    }
    this.tree.dataset.columns = String(columns);
    this.tree.replaceChildren();
    if (!tiles.size) {
      const empty = node('div', this.tree, '', 'vb-tree-empty');
      node('p', empty, 'Try a reward name, type, collection or level.');
      const widen = filter !== 'all' && BRANCHES.some(branch => branch.items.some(item => matchesReward(item, query)));
      button(empty, widen ? 'SEARCH ALL' : 'CLEAR SEARCH', 'vb-track-link', () => {
        if (widen) this.setFilter('all');
        else { this.search.value = ''; this.renderTree(); }
        this.search.focus();
      });
      return;
    }
    for (const branch of branches) {
      const section = node('section', this.tree, '', 'vb-tree-branch');
      section.dataset.branch = branch.id;
      const header = node('div', section, '', 'vb-tree-branch-head');
      const heading = node('h4', header, branch.name);
      heading.id = `tree-branch-${branch.id}`;
      section.setAttribute('aria-labelledby', heading.id);
      const owned = branch.items.filter(item => tiles.get(item.id).owned).length;
      node('span', header, `${owned} / ${branch.items.length}`, 'vb-tree-branch-progress');
      bar(header, owned, branch.items.length, `${owned} of ${branch.items.length} unlocked. ${branch.detail}`);
      header.hidden = !query && !columns;
      const tree = node('ul', section, '', 'vb-tree-lanes');
      tree.setAttribute('role', 'tree');
      tree.setAttribute('aria-label', `${branch.name[0]}${branch.name.slice(1).toLowerCase()} unlock tree`);
      // Matching children must remain reachable even if the parent didn't match.
      const lanes = query ? branch.items.map((item, lane) => [{ id: item.id, lane, sides: [] }]) : branch.lanes;
      for (const lane of lanes) this.renderLane(tree, lane, 1, upcoming, tiles);
      if (scroll.has(branch.id)) tree.scrollTop = scroll.get(branch.id);
    }
    rovingSync(this.tree, '[role=treeitem]', this.selected ? this.row(this.selected) : null);
  }

  renderLane(parent, steps, level, upcoming, tiles) {
    for (const step of steps) {
      const tile = tiles.get(step.id);
      const item = tile.item;
      const row = node('li', parent, '', 'vb-tree-item');
      row.setAttribute('role', 'treeitem');
      row.setAttribute('aria-level', String(level));
      row.setAttribute('aria-selected', String(this.selected === step.id));
      row.tabIndex = -1;
      row.dataset.state = TREE_STATE[tile.state];
      row.dataset.lane = String(step.lane);
      if (step === steps[0]) row.dataset.laneStart = 'true';
      if (step === steps.at(-1)) row.dataset.laneEnd = 'true';
      row.dataset.treeNode = step.id;
      row.dataset.focusKey = `tree:${step.id}`;
      if (tile.state === 'equipped') row.dataset.equipped = 'true';
      if (upcoming.has(step.id)) row.dataset.upcoming = 'true';
      const fresh = this.host.isNew(step.id);
      if (fresh) row.dataset.new = step.id;
      const card = node('div', row, '', 'vb-tree-node');
      card.dataset.node = step.id;
      card.dataset.cosmetic = step.id;
      node('span', card, String(item.level), 'vb-tree-marker').setAttribute('aria-hidden', 'true');
      art(card, item, 'thumb');
      const copy = node('span', card, '', 'vb-tree-copy');
      node('strong', copy, item.name, 'vb-tree-name');
      const gate = item.masteryTier ? ` · ${badgeName(item.weapon)} ${MASTERY_TIERS.find(tier => tier.id === item.masteryTier).numeral}`
        : item.combatScore ? ` · ${format(item.combatScore)} COMBAT` : '';
      node('small', copy, `${KIND_LABELS[item.kind]}${gate}`, 'vb-tree-meta');
      if (item.detail) node('span', copy, item.detail, 'vb-tree-detail');
      node('span', copy, `Level ${item.level}.`, 'vb-sr');
      const state = node('span', card, '', 'vb-tree-state');
      const label = tile.owned ? (tile.state === 'equipped' ? 'EQUIPPED' : 'UNLOCKED')
        : tile.xpToGo ? `${format(tile.xpToGo)} XP LEFT` : tile.chip || 'LOCKED';
      state.title = label;
      node('span', state, label, 'vb-tree-requirement');
      glyph(state, tile.owned ? tile.state : 'locked');
      if (fresh) { const chip = node('span', copy, 'NEW', 'vb-tree-chip vb-new-chip'); row.onSeen = () => chip.remove(); }
      else if (row.dataset.upcoming) node('span', copy, tile.xpToGo ? `${format(tile.xpToGo)} XP LEFT` : 'UP NEXT', 'vb-tree-chip');
      if (step.sides.length) {
        const group = node('ul', row, '', 'vb-tree-side');
        group.setAttribute('role', 'group');
        for (const lane of step.sides) this.renderLane(group, lane, level + 1, upcoming, tiles);
      }
    }
  }

  /** Inspect a tree node; the page does not scroll. */
  selectNode(id, { from = null } = {}) {
    if (!treeNode(id)) return;
    this.selected = id;
    for (const row of this.tree.querySelectorAll('[role=treeitem]')) row.setAttribute('aria-selected', String(row.dataset.treeNode === id));
    const row = from || this.row(id);
    if (row) { rovingSync(this.tree, '[role=treeitem]', row); row.focus({ preventScroll: true }); }
    this.host.inspector.inspect(id, { pin: true, reveal: true });
  }

  row(id) { return [...this.tree.querySelectorAll('[role=treeitem]')].find(row => row.dataset.treeNode === id) || null; }

  /** Journey chips and goal cards: clear a hiding filter, select, scroll into view. */
  reveal(id) {
    const item = treeNode(id);
    if (!item || !levelTrack(item)) return false;
    const hidden = this.filter !== 'all' && this.filter !== item.branch;
    if (hidden || this.search.value) {
      this.search.value = '';
      this.setFilter(hidden ? 'all' : this.filter);
    }
    const row = this.row(id);
    this.selectNode(id, { from: row });
    row?.scrollIntoView({ block: row.querySelector('[role=group]') ? 'start' : 'center', behavior: 'instant' });
    return true;
  }
}

function goalLine(goal, item) {
  if (goal.type === 'level') return `${format(goal.remaining)} XP TO LV ${item?.level}`;
  if (goal.type === 'mastery') {
    const tier = MASTERY_TIERS.find(entry => entry.id === item?.masteryTier);
    return `${badgeName(goal.weapon).toUpperCase()} ${tier?.numeral || ''} · ${format(goal.current)} / ${format(goal.target)}`;
  }
  return goal.unit === 'weapons' ? `${format(goal.current)} / ${format(goal.target)} WEAPONS` : `COMBAT SCORE ${format(goal.current)} / ${format(goal.target)}`;
}

function goalValueText(goal, item) {
  if (goal.type === 'level') return `${format(goal.remaining)} XP to level ${item?.level}`;
  return `${format(goal.current)} of ${format(goal.target)} ${goal.unit === 'weapons' ? 'weapons' : 'score'}`;
}
