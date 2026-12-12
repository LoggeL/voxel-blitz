// Career navigation, targets and read receipts. All grants flow through the
// shared gate rules, even in this small fake-DOM test.
import assert from 'node:assert/strict';
import { fire, installFakeDom } from './lib/fake-dom.mjs';
import {
  CAREER_CATALOG, careerView, defaultCosmeticLoadout, nextGoals, reconcileCareerUnlocks, treeNode, xpForLevel,
} from '../shared/career.js';
import { COLLECTIONS, LEVEL_REWARDS, collected, defaultReward, remainingText, reviewQueue } from '../public/js/ui/armory/career-path.js';
import { SEEN_PREFIX, SeenStore } from '../public/js/ui/armory/seen-store.js';

const dom = installFakeDom({ width: 1440 });
const { ProgressionTree } = await import('../public/js/ui/progression.js');
function career(xp) {
  const profile = { xp, equipped: { ...defaultCosmeticLoadout(), theme: 'amber', title: 'rookie' },
    owned: ['amber', 'rookie'], kills: 0, pvpKills: 0, wins: 0, matches: 0, mastery: {} };
  reconcileCareerUnlocks(profile);
  return careerView(profile);
}

let server = career(0);
const first = nextGoals(server)[0].id;
const later = 'warden';
assert.equal(defaultReward(server, null, []), first);
assert.equal(defaultReward(server, 'bad-id', [first]), first);
assert.equal(defaultReward(server, later, [first]), later, 'long-term goal has priority');
assert.equal(remainingText(server, treeNode(first)), `LV 2 · ${xpForLevel(2)} XP`);
assert.match(remainingText(server, treeNode(later)), /^NEEDS /);
assert.equal(collected(server), server.owned.length);
assert.equal(collected({ owned: CAREER_CATALOG.map(i => i.id) }), CAREER_CATALOG.length);
assert.equal(new Set(LEVEL_REWARDS.map(r => r.id)).size, LEVEL_REWARDS.length);
assert.ok(LEVEL_REWARDS.every((item, i) => !i || LEVEL_REWARDS[i - 1].level <= item.level));
for (const [name, items] of COLLECTIONS) {
  assert.ok(items.length > 1 && items.every(item => item.collection === name));
  assert.equal(collected({ owned: items.map(i => i.id) }, items), items.length);
}
assert.deepEqual(reviewQueue(server, ['rookie', 'amber', later], ['amber', 'invalid']), ['rookie', 'amber']);
const noStorage = new SeenStore(null, null);
noStorage.sync(server);
noStorage.track(first);
assert.equal(noStorage.tracked, first, 'a target still works in memory when storage is disabled');
assert.equal(noStorage.available, false);
noStorage.track(null);
assert.equal(noStorage.tracked, null);

const menu = document.createElement('div');
menu.id = 'menu';
for (const name of ['vb-main-nav', 'vb-menu-showcase']) {
  const child = document.createElement('div');
  child.className = name;
  menu.append(child);
}
document.body.append(menu);
const get = id => document.getElementById(id);
const query = selector => document.querySelector(selector);
const viewer = () => Promise.reject(new Error('no WebGL'));
let posts = 0;
globalThis.fetch = async (url, options) => {
  if (options.method === 'POST') posts++;
  return { ok: true, json: async () => structuredClone(server) };
};
const accounts = { user: null, async refresh() {} };
const armory = new ProgressionTree({ accounts, loadViewer: viewer });
try {
  await armory.start();
  clearInterval(armory.timer);
  await armory.open();
  const { inspector, panels, career: panel } = armory;
  assert.equal(armory.tab, 'career');
  assert.ok(panels.career.contains(inspector.root) && panel.display.contains(inspector.stage));
  assert.equal(inspector.current.id, first);
  assert.equal(query('.vb-career-menu-art').dataset.item, first, 'the menu shows the reward that will open');
  assert.equal(inspector.action.disabled, true);
  assert.equal(inspector.track.hidden, false);
  assert.equal(panel.cards.size, LEVEL_REWARDS.length);
  assert.equal([...panel.cards.values()].filter(card => card.tabIndex === 0).length, 1);
  panel.cards.get(first).focus();
  fire(panel.cards.get(first), 'keydown', { key: 'End' });
  assert.equal(panel.selected, LEVEL_REWARDS.at(-1).id);
  assert.equal(panel.forward.disabled, true);
  fire(document.activeElement, 'keydown', { key: 'Home' });
  assert.equal(panel.selected, LEVEL_REWARDS[0].id);
  assert.equal(inspector.track.hidden, true, 'already earned rewards cannot be tracked');
  armory.trackReward('amber');
  assert.equal(armory.trackedId, null);
  panel.cards.get(later).click();
  assert.equal(inspector.parent.hidden, false);
  inspector.parent.click();
  assert.equal(panel.selected, treeNode(later).parent);
  panel.filters.collections.click();
  for (const [i, control] of panel.setButtons.entries()) {
    control.click();
    assert.deepEqual([...panel.cards.keys()], COLLECTIONS[i][1].map(item => item.id));
  }
  panel.filters.goals.click();
  const mastery = nextGoals(server).find(goal => goal.type === 'mastery').id;
  panel.cards.get(mastery).click();
  inspector.track.click();
  assert.equal(armory.trackedId, mastery);
  assert.equal(query('.vb-career-menu-art').dataset.item, mastery);
  assert.ok(get('career-menu-preview').textContent.includes(treeNode(mastery).name));
  assert.equal(new SeenStore(null, dom.localStorage).tracked, mastery);
  assert.equal(new SeenStore('other', dom.localStorage).tracked, null);
  armory.setTab('progress');
  assert.ok(inspector.root.contains(inspector.stage));
  armory.setTab('career');
  assert.equal(inspector.current.id, mastery);
  assert.equal(document.querySelectorAll('.vb-armory-stage').length, 1);
  armory.close();
  await armory.open();
  assert.equal(inspector.current.id, mastery);
  panel.filters.levels.click();
  panel.cards.get(first).click();
  inspector.track.click();
  assert.equal(armory.trackedId, first);
  assert.equal(posts, 0, 'tracking, inspecting and keyboard navigation never change the career');
  armory.close();

  server = career(xpForLevel(2));
  await armory.request();
  assert.equal(armory.trackedId, first, 'an achieved target stays until reviewed');
  assert.equal(get('career-menu-preview').dataset.highlight, 'new');
  assert.equal(query('.vb-career-menu-art').dataset.item, first);
  await armory.open();
  assert.equal(panel.group, 'new');
  assert.equal(panel.selected, first);
  assert.equal(armory.isNew(first), true, 'opening the dialog does not acknowledge the reward');
  const pending = [...panel.cards.keys()];
  inspector.preview(first);
  await new Promise(resolve => setTimeout(resolve, 135));
  inspector.refresh();
  assert.ok(armory.isNew(first));
  panel.cards.get(first).click();
  assert.equal(armory.isNew(first), false);
  assert.equal(armory.trackedId, null);
  await armory.request();
  assert.deepEqual([...panel.cards.keys()], pending, 'a refresh does not shuffle reviewed rewards');
  assert.equal(panel.selected, first);
  assert.equal(inspector.track.hidden, true);
  assert.equal(inspector.action.disabled, false);
  armory.markAllSeen();
  assert.equal(armory.newIds().length, 0);
  assert.equal(posts, 0);
  armory.close();
  await armory.open();
  assert.equal(panel.selected, nextGoals(server)[0].id);
  assert.equal(panel.filters.new.hidden, true);

  armory.trackReward(later);
  accounts.user = { id: 'pilot', username: 'Pilot' };
  server = career(xpForLevel(112));
  armory.resetIdentity();
  assert.ok(armory.body.hidden && armory.strip.hidden && !armory.waiting.hidden,
    'the previous profile and its actions disappear synchronously');
  assert.equal(get('career-menu-preview').title, '');
  assert.equal(get('career-menu-preview').dataset.highlight, undefined);
  await armory.request();
  assert.ok(!armory.body.hidden && !armory.strip.hidden && armory.waiting.hidden);
  assert.equal(armory.trackedId, null);
  assert.equal(new SeenStore(null, dom.localStorage).tracked, later, 'guest identity remains independent');
  assert.ok(dom.localStorage.getItem(SEEN_PREFIX + accounts.user.id));
  armory.setTab('progress');
  assert.ok(armory.progress.row(inspector.current.id), 'after the last level, Unlocks still presents a visible tree reward');
  assert.equal(posts, 0);
  const realFetch = globalThis.fetch;
  let fail;
  globalThis.fetch = () => new Promise((_, reject) => { fail = reject; });
  const previous = armory.request();
  accounts.user = null;
  globalThis.fetch = async () => { throw new Error('dropped connection'); };
  armory.resetIdentity();
  await new Promise(resolve => setImmediate(resolve));
  assert.ok(armory.body.hidden && !armory.retry.hidden);
  assert.match(armory.waitingMessage.textContent, /unavailable/);
  server = career(0);
  globalThis.fetch = realFetch;
  armory.retry.click();
  await new Promise(resolve => setImmediate(resolve));
  assert.ok(!armory.body.hidden && armory.waiting.hidden);
  assert.equal(armory.profile.level, 1);
  fail(new Error('late error from the old account'));
  assert.equal(await previous, null, 'an obsolete network error cannot replace a successful retry');
  console.log(`Career: ${LEVEL_REWARDS.length} milestones, ${COLLECTIONS.length} sets, tracked goals, keyboard, stable new rewards, one inspector and account isolation passed.`);
} finally {
  armory.dispose();
  dom.restore();
}
